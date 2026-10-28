-- Lock the public API down before routing all reads and writes through the app server.
-- Keep existing rows and data intact; the destructive bootstrap SQL is not used here.
alter table public.products enable row level security;
alter table public.approved_users enable row level security;
alter table public.requisition_requests enable row level security;
alter table public.stock_movements enable row level security;

do $$
declare policy_row record;
begin
  for policy_row in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('products', 'approved_users', 'requisition_requests', 'stock_movements')
  loop
    execute format('drop policy %I on %I.%I', policy_row.policyname, policy_row.schemaname, policy_row.tablename);
  end loop;
end;
$$;

revoke all privileges on table public.products, public.approved_users,
  public.requisition_requests, public.stock_movements from public, anon, authenticated;
grant all privileges on table public.products, public.approved_users,
  public.requisition_requests, public.stock_movements to service_role;

create table public.inventory_action_receipts (
  actor_id text not null,
  idempotency_key uuid not null,
  response jsonb,
  created_at timestamptz not null default now(),
  primary key (actor_id, idempotency_key)
);
alter table public.inventory_action_receipts enable row level security;
revoke all privileges on table public.inventory_action_receipts from public, anon, authenticated;
grant all privileges on table public.inventory_action_receipts to service_role;

create or replace function public.execute_inventory_action_inner(
  p_action text,
  p_payload jsonb,
  p_actor_id text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor public.approved_users%rowtype;
  product_row public.products%rowtype;
  request_row public.requisition_requests%rowtype;
  movement_id text;
  action_id text;
  result jsonb;
  amount numeric(10,3);
  new_stock numeric(10,3);
  actor_is_cafe boolean;
begin
  select * into actor from public.approved_users
    where telegram_user_id = p_actor_id and is_active = true;
  if not found then raise exception 'Active approved account required'; end if;

  if jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'Action payload must be an object';
  end if;

  actor_is_cafe := actor.role in ('cafe_manager', 'cafe_staff');

  case p_action
    when 'create_requisition' then
      if not actor_is_cafe then raise exception 'Only cafe staff can request stock'; end if;
      if coalesce(p_payload->>'urgency','normal') not in ('normal','urgent','critical') then raise exception 'Urgency is invalid'; end if;
      amount := (p_payload->>'quantity')::numeric;
      if amount is null or amount <= 0 then raise exception 'Quantity must be greater than zero'; end if;
      select * into product_row from public.products where product_id = p_payload->>'product_id' and is_active = true;
      if not found then raise exception 'Active product not found'; end if;
      action_id := 'REQ-' || gen_random_uuid()::text;
      insert into public.requisition_requests (
        id, product_id, product_name, sku, unit, requested_quantity, urgency, reason,
        cafe_name, created_by_user_id, created_by_name, status
      ) values (
        action_id, product_row.product_id, product_row.name, product_row.sku, product_row.unit,
        amount, coalesce(nullif(p_payload->>'urgency',''), 'normal'), nullif(btrim(p_payload->>'reason'),''),
        coalesce(nullif(btrim(actor.location),''), 'Main Branch'), actor.telegram_user_id,
        actor.display_name, 'pending_admin'
      ) returning to_jsonb(requisition_requests) into result;
      return result;

    when 'approve_requisition' then
      if actor.role <> 'admin' then raise exception 'Only administrators can approve requisitions'; end if;
      amount := nullif(p_payload->>'quantity','')::numeric;
      select * into request_row from public.requisition_requests where id = p_payload->>'id' for update;
      if not found then raise exception 'Requisition not found'; end if;
      if request_row.status <> 'pending_admin' then raise exception 'Requisition has already been processed'; end if;
      if amount is null then amount := request_row.requested_quantity; end if;
      if amount <= 0 or amount > request_row.requested_quantity then raise exception 'Approved quantity must be positive and no greater than requested'; end if;
      update public.requisition_requests set status='approved_warehouse', approved_quantity=amount,
        admin_approved_by=actor.display_name, admin_approved_at=now(),
        admin_notes=coalesce(nullif(btrim(p_payload->>'note'),''),'Approved by Admin'), updated_at=now()
        where id=request_row.id returning to_jsonb(requisition_requests) into result;
      return result;

    when 'reject_requisition' then
      if actor.role <> 'admin' then raise exception 'Only administrators can reject requisitions'; end if;
      select * into request_row from public.requisition_requests where id = p_payload->>'id' for update;
      if not found then raise exception 'Requisition not found'; end if;
      if request_row.status <> 'pending_admin' then raise exception 'Requisition has already been processed'; end if;
      update public.requisition_requests set status='rejected', admin_approved_by=actor.display_name,
        admin_approved_at=now(), admin_notes=coalesce(nullif(btrim(p_payload->>'note'),''),'Rejected by Admin'), updated_at=now()
        where id=request_row.id returning to_jsonb(requisition_requests) into result;
      return result;

    when 'dispatch_requisition' then
      if actor.role not in ('warehouse_manager','admin') then raise exception 'Only warehouse managers can dispatch stock'; end if;
      select * into request_row from public.requisition_requests where id = p_payload->>'id' for update;
      if not found then raise exception 'Requisition not found'; end if;
      if request_row.status <> 'approved_warehouse' then raise exception 'Requisition must be approved before dispatch'; end if;
      amount := coalesce(request_row.approved_quantity, request_row.requested_quantity);
      select * into product_row from public.products where product_id=request_row.product_id for update;
      if not found then raise exception 'Product not found'; end if;
      if product_row.warehouse_stock < amount then raise exception 'Warehouse stock is insufficient'; end if;
      update public.products set warehouse_stock=warehouse_stock-amount, updated_at=now() where product_id=product_row.product_id returning * into product_row;
      update public.requisition_requests set status='dispatched', dispatched_by=actor.display_name,
        dispatched_at=now(), dispatch_tracking_ref=coalesce(nullif(btrim(p_payload->>'tracking_ref'),''),'TRK-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8))),
        dispatch_notes=coalesce(nullif(btrim(p_payload->>'note'),''),'Packed and dispatched from Central Distribution.'),
        admin_notified=true, updated_at=now() where id=request_row.id returning * into request_row;
      movement_id := 'mov-' || gen_random_uuid()::text;
      insert into public.stock_movements(id,product_id,sku,product_name,unit,movement_type,quantity_delta,target_location,note,request_id,actor_telegram_id)
        values(movement_id,product_row.product_id,product_row.sku,product_row.name,product_row.unit,'warehouse_dispatch',-amount,'warehouse',
          'Warehouse dispatch for ' || request_row.id || ' to ' || request_row.cafe_name || '. Tracking: ' || request_row.dispatch_tracking_ref,
          request_row.id,actor.telegram_user_id);
      return jsonb_build_object('requisition',to_jsonb(request_row),'product',to_jsonb(product_row));

    when 'confirm_delivery' then
      if not actor_is_cafe then raise exception 'Only cafe staff can confirm deliveries'; end if;
      select * into request_row from public.requisition_requests where id = p_payload->>'id' for update;
      if not found then raise exception 'Requisition not found'; end if;
      if request_row.status <> 'dispatched' then raise exception 'Only dispatched requisitions can be received'; end if;
      if coalesce(nullif(btrim(actor.location),''),'Main Branch') <> request_row.cafe_name then raise exception 'Delivery belongs to a different cafe'; end if;
      amount := coalesce(nullif(p_payload->>'quantity','')::numeric, request_row.approved_quantity, request_row.requested_quantity);
      if amount <= 0 or amount > coalesce(request_row.approved_quantity,request_row.requested_quantity) then raise exception 'Received quantity is outside the approved amount'; end if;
      if coalesce(p_payload->>'condition','') not in ('good','damaged','partial') then raise exception 'Delivery condition is invalid'; end if;
      select * into product_row from public.products where product_id=request_row.product_id for update;
      if not found then raise exception 'Product not found'; end if;
      update public.products set balance=balance+amount, updated_at=now() where product_id=product_row.product_id returning * into product_row;
      update public.requisition_requests set status='delivered_completed', received_quantity=amount,
        received_by=actor.display_name, received_at=now(), delivery_condition=p_payload->>'condition',
        delivery_report_notes=coalesce(nullif(btrim(p_payload->>'notes'),''),'Received by ' || actor.display_name), updated_at=now()
        where id=request_row.id returning * into request_row;
      movement_id := 'mov-' || gen_random_uuid()::text;
      insert into public.stock_movements(id,product_id,sku,product_name,unit,movement_type,quantity_delta,target_location,note,request_id,actor_telegram_id)
        values(movement_id,product_row.product_id,product_row.sku,product_row.name,product_row.unit,'stock_in',amount,'cafe',
          'Delivery report for ' || request_row.id || ': ' || request_row.delivery_report_notes,request_row.id,actor.telegram_user_id);
      return jsonb_build_object('requisition',to_jsonb(request_row),'product',to_jsonb(product_row));

    when 'warehouse_adjust' then
      if actor.role not in ('warehouse_manager','admin') then raise exception 'Only warehouse managers can adjust warehouse stock'; end if;
      amount := (p_payload->>'quantity_delta')::numeric;
      if amount is null or amount = 0 then raise exception 'Enter a valid non-zero quantity'; end if;
      select * into product_row from public.products where product_id=p_payload->>'product_id' for update;
      if not found then raise exception 'Product not found'; end if;
      new_stock := product_row.warehouse_stock + amount;
      if new_stock < 0 then raise exception 'Warehouse stock cannot be negative'; end if;
      update public.products set warehouse_stock=new_stock, updated_at=now() where product_id=product_row.product_id returning * into product_row;
      movement_id := 'mov-' || gen_random_uuid()::text;
      insert into public.stock_movements(id,product_id,sku,product_name,unit,movement_type,quantity_delta,target_location,note,request_id,actor_telegram_id)
        values(movement_id,product_row.product_id,product_row.sku,product_row.name,product_row.unit,
          case when amount > 0 then 'warehouse_purchase' else 'warehouse_adjustment' end,amount,'warehouse',
          coalesce(nullif(btrim(p_payload->>'reason'),''),case when amount > 0 then 'New supplier purchase restock' else 'Warehouse inventory write-off/deduction' end),
          'req-whse-adj-' || gen_random_uuid()::text,actor.telegram_user_id);
      return to_jsonb(product_row);

    when 'cafe_usage' then
      if not actor_is_cafe then raise exception 'Only cafe staff can record cafe usage'; end if;
      amount := (p_payload->>'quantity')::numeric;
      if amount is null or amount <= 0 then raise exception 'Enter a valid quantity greater than zero'; end if;
      select * into product_row from public.products where product_id=p_payload->>'product_id' and is_active=true for update;
      if not found then raise exception 'Active product not found'; end if;
      if product_row.balance < amount then raise exception 'Cafe stock is insufficient'; end if;
      update public.products set balance=balance-amount, updated_at=now() where product_id=product_row.product_id returning * into product_row;
      movement_id := 'mov-' || gen_random_uuid()::text;
      insert into public.stock_movements(id,product_id,sku,product_name,unit,movement_type,quantity_delta,target_location,note,request_id,actor_telegram_id)
        values(movement_id,product_row.product_id,product_row.sku,product_row.name,product_row.unit,'stock_out',-amount,'cafe',
          coalesce(nullif(btrim(p_payload->>'reason'),''),'Cafe stock usage'), 'req-cafe-use-' || gen_random_uuid()::text, actor.telegram_user_id);
      return to_jsonb(product_row);

    when 'create_product' then
      if actor.role <> 'admin' then raise exception 'Only administrators can add products'; end if;
      if nullif(btrim(p_payload->>'sku'),'') is null or nullif(btrim(p_payload->>'name'),'') is null or nullif(btrim(p_payload->>'unit'),'') is null then raise exception 'SKU, name and unit are required'; end if;
      amount := coalesce(nullif(p_payload->>'warehouse_stock','')::numeric,0);
      if amount < 0 then raise exception 'Initial warehouse stock cannot be negative'; end if;
      if coalesce(nullif(p_payload->>'min_stock','')::numeric,0) < 0 then raise exception 'Minimum stock cannot be negative'; end if;
      insert into public.products(product_id,sku,name,unit,category,min_stock,is_active,balance,warehouse_stock)
        values(gen_random_uuid()::text,upper(btrim(p_payload->>'sku')),btrim(p_payload->>'name'),btrim(p_payload->>'unit'),
          coalesce(nullif(btrim(p_payload->>'category'),''),'General'), greatest(coalesce(nullif(p_payload->>'min_stock','')::numeric,0),0),true,0,amount)
        returning * into product_row;
      if amount > 0 then
        movement_id := 'mov-' || gen_random_uuid()::text;
        insert into public.stock_movements(id,product_id,sku,product_name,unit,movement_type,quantity_delta,target_location,note,request_id,actor_telegram_id)
          values(movement_id,product_row.product_id,product_row.sku,product_row.name,product_row.unit,'warehouse_purchase',amount,'warehouse','Opening warehouse balance','req-opening-' || gen_random_uuid()::text,actor.telegram_user_id);
      end if;
      return to_jsonb(product_row);

    when 'update_product' then
      if actor.role not in ('admin','warehouse_manager') then raise exception 'Admin or warehouse manager access required'; end if;
      select * into product_row from public.products where product_id=p_payload->>'product_id' for update;
      if not found then raise exception 'Product not found'; end if;
      if actor.role='warehouse_manager' and p_payload ?| array['min_stock','is_active'] then raise exception 'Only administrators can change minimum stock or product status'; end if;
      if p_payload ? 'warehouse_stock' then
        new_stock := (p_payload->>'warehouse_stock')::numeric;
        if new_stock < 0 then raise exception 'Warehouse stock cannot be negative'; end if;
        amount := new_stock-product_row.warehouse_stock;
      else
        amount := 0;
      end if;
      update public.products set
        sku=coalesce(nullif(upper(btrim(p_payload->>'sku')),''),sku),
        name=coalesce(nullif(btrim(p_payload->>'name'),''),name),
        unit=coalesce(nullif(btrim(p_payload->>'unit'),''),unit),
        category=coalesce(nullif(btrim(p_payload->>'category'),''),category),
        min_stock=coalesce(nullif(p_payload->>'min_stock','')::numeric,min_stock),
        warehouse_stock=coalesce(new_stock,warehouse_stock),
        updated_at=now()
      where product_id=product_row.product_id returning * into product_row;
      if product_row.min_stock < 0 then raise exception 'Minimum stock cannot be negative'; end if;
      if amount <> 0 then
        movement_id := 'mov-' || gen_random_uuid()::text;
        insert into public.stock_movements(id,product_id,sku,product_name,unit,movement_type,quantity_delta,target_location,note,request_id,actor_telegram_id)
          values(movement_id,product_row.product_id,product_row.sku,product_row.name,product_row.unit,'warehouse_adjustment',amount,'warehouse',
            'Stock count adjusted in product editor','req-product-edit-' || gen_random_uuid()::text,actor.telegram_user_id);
      end if;
      return to_jsonb(product_row);

    when 'toggle_product' then
      if actor.role <> 'admin' then raise exception 'Only administrators can change product status'; end if;
      update public.products set is_active=not is_active, updated_at=now() where product_id=p_payload->>'product_id' returning * into product_row;
      if not found then raise exception 'Product not found'; end if;
      return to_jsonb(product_row);

    when 'delete_product' then
      if actor.role <> 'admin' then raise exception 'Only administrators can archive products'; end if;
      update public.products set is_active=false, updated_at=now() where product_id=p_payload->>'product_id' returning * into product_row;
      if not found then raise exception 'Product not found'; end if;
      return to_jsonb(product_row);

    when 'add_user' then
      if actor.role <> 'admin' then raise exception 'Only administrators can add staff'; end if;
      if coalesce(p_payload->>'role','') not in ('admin','cafe_manager','warehouse_manager','cafe_staff') then raise exception 'Staff role is invalid'; end if;
      if coalesce(p_payload->>'telegram_user_id','') !~ '^\d{1,20}$' then raise exception 'Telegram user ID is invalid'; end if;
      insert into public.approved_users(telegram_user_id,username,display_name,role,is_active,location)
        values(p_payload->>'telegram_user_id',coalesce(nullif(regexp_replace(btrim(p_payload->>'username'),'^[ @]+','','g'),''),'user_' || (p_payload->>'telegram_user_id')),
          coalesce(nullif(btrim(p_payload->>'display_name'),''),'User ' || (p_payload->>'telegram_user_id')),
          p_payload->>'role',true,coalesce(nullif(btrim(p_payload->>'location'),''),'Main Branch'))
        returning * into actor;
      return to_jsonb(actor);

    when 'toggle_user' then
      if actor.role <> 'admin' then raise exception 'Only administrators can change staff access'; end if;
      if p_payload->>'telegram_user_id'=actor.telegram_user_id then raise exception 'You cannot deactivate your own account'; end if;
      select * into actor from public.approved_users where telegram_user_id=p_payload->>'telegram_user_id' for update;
      if not found then raise exception 'Staff user not found'; end if;
      if actor.is_active and actor.role='admin' and (select count(*) from public.approved_users where role='admin' and is_active)>1 then
        update public.approved_users set is_active=false, updated_at=now() where telegram_user_id=actor.telegram_user_id returning * into actor;
      elsif actor.is_active and actor.role='admin' then raise exception 'At least one active administrator must remain';
      else update public.approved_users set is_active=not is_active, updated_at=now() where telegram_user_id=actor.telegram_user_id returning * into actor;
      end if;
      return to_jsonb(actor);

    when 'delete_user' then
      if actor.role <> 'admin' then raise exception 'Only administrators can remove staff'; end if;
      if p_payload->>'telegram_user_id'=actor.telegram_user_id then raise exception 'You cannot remove your own account'; end if;
      select * into actor from public.approved_users where telegram_user_id=p_payload->>'telegram_user_id' for update;
      if not found then raise exception 'Staff user not found'; end if;
      if actor.is_active and actor.role='admin' and (select count(*) from public.approved_users where role='admin' and is_active)>1 then
        update public.approved_users set is_active=false, updated_at=now() where telegram_user_id=actor.telegram_user_id returning * into actor;
      elsif actor.is_active and actor.role='admin' then raise exception 'At least one active administrator must remain';
      end if;
      return to_jsonb(actor);

    else
      raise exception 'Unknown inventory action';
  end case;
end;
$$;

create or replace function public.execute_inventory_action(
  p_action text,
  p_payload jsonb,
  p_actor_id text,
  p_idempotency_key uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  inserted_count integer;
  stored_response jsonb;
begin
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  insert into public.inventory_action_receipts(actor_id,idempotency_key,response)
    values(p_actor_id,p_idempotency_key,null) on conflict do nothing;
  get diagnostics inserted_count = row_count;
  if inserted_count = 0 then
    select response into stored_response from public.inventory_action_receipts
      where actor_id=p_actor_id and idempotency_key=p_idempotency_key;
    if stored_response is null then raise exception 'Action is already processing'; end if;
    return stored_response;
  end if;

  stored_response := public.execute_inventory_action_inner(p_action,p_payload,p_actor_id);
  update public.inventory_action_receipts set response=stored_response
    where actor_id=p_actor_id and idempotency_key=p_idempotency_key;
  return stored_response;
end;
$$;

revoke all on function public.execute_inventory_action_inner(text,jsonb,text) from public, anon, authenticated, service_role;
revoke all on function public.execute_inventory_action(text,jsonb,text,uuid) from public, anon, authenticated;
grant execute on function public.execute_inventory_action(text,jsonb,text,uuid) to service_role;
alter function public.check_stock_balance() set search_path = pg_catalog, public, pg_temp;
grant usage on schema public to service_role;


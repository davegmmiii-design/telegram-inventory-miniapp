import os

from fastapi import FastAPI

APP_NAME = os.getenv("APP_NAME", "Telegram Inventory")
app = FastAPI(title=APP_NAME, version="0.1.0")


@app.get("/")
def home():
    return {
        "app": APP_NAME,
        "status": "starting",
        "message": "Inventory API is running. Database setup is the next milestone."
    }


@app.get("/health")
def health():
    return {"status": "ok"}

"""
main.py
───────
Production entry point.  Run with:

    cd backend
    uvicorn main:app --host 0.0.0.0 --port 8000
"""

import uvicorn
from api.app import create_app
from config import settings

app = create_app()

if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host=settings.api_host,
        port=settings.api_port,
        reload=False,
    )

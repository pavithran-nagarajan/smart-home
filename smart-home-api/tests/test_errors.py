import httpx
from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, field_validator

from app.core.errors import AppError
from app.main import create_app


class Item(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str
    age: int

    @field_validator("email")
    @classmethod
    def _check_email(cls, v: str) -> str:
        if "@" not in v:
            raise ValueError("Enter a valid email address.")
        return v


def _app_with_routes() -> httpx.ASGITransport:
    app = create_app()
    router = APIRouter()

    @router.get("/t/app-error")
    async def app_error() -> None:
        raise AppError("email_taken", "That email is already registered.", 409)

    @router.get("/t/app-error-fields")
    async def app_error_fields() -> None:
        raise AppError("validation_error", "Bad.", 422, fields={"a": "b"}, headers={"X-Test": "1"})

    @router.post("/t/items")
    async def items(item: Item) -> dict[str, str]:
        return {"email": item.email}

    @router.get("/t/boom")
    async def boom() -> None:
        raise RuntimeError("secret internal detail")

    app.include_router(router)
    return httpx.ASGITransport(app=app, raise_app_exceptions=False)


async def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=_app_with_routes(), base_url="http://test")


async def test_app_error_without_fields() -> None:
    async with await _client() as c:
        r = await c.get("/t/app-error")
    assert r.status_code == 409
    assert r.json() == {
        "error": {"code": "email_taken", "message": "That email is already registered."}
    }


async def test_app_error_with_fields_and_headers() -> None:
    async with await _client() as c:
        r = await c.get("/t/app-error-fields")
    assert r.json()["error"]["fields"] == {"a": "b"}
    assert r.headers["x-test"] == "1"


async def test_validation_error_remapped_with_fields() -> None:
    async with await _client() as c:
        r = await c.post("/t/items", json={"email": "nope", "age": "x", "extra": 1})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error"
    assert err["message"] == "Some fields are invalid."
    assert err["fields"]["email"] == "Enter a valid email address."
    assert "age" in err["fields"]
    assert "extra" in err["fields"]
    assert "detail" not in r.json()


async def test_validation_error_missing_body() -> None:
    async with await _client() as c:
        r = await c.post("/t/items")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation_error"
    assert r.json()["error"]["fields"]


async def test_unhandled_exception_returns_500_without_trace() -> None:
    async with await _client() as c:
        r = await c.get("/t/boom")
    assert r.status_code == 500
    assert r.json() == {"error": {"code": "internal_error", "message": "Something went wrong."}}
    assert "secret" not in r.text
    assert "Traceback" not in r.text


async def test_404_uses_error_format() -> None:
    async with await _client() as c:
        r = await c.get("/does-not-exist")
    assert r.status_code == 404
    assert r.json() == {"error": {"code": "not_found", "message": "Not found."}}


async def test_405_uses_error_format_and_keeps_allow_header() -> None:
    async with await _client() as c:
        r = await c.post("/health")
    assert r.status_code == 405
    assert r.json()["error"]["code"] == "method_not_allowed"
    assert "GET" in r.headers["allow"]

import logging
from collections.abc import Mapping
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.schemas.common import ErrorBody, ErrorResponse

logger = logging.getLogger(__name__)

_STATUS_CODES: dict[int, tuple[str, str]] = {
    400: ("bad_request", "The request could not be processed."),
    401: ("not_authenticated", "Authentication required."),
    403: ("forbidden", "You do not have access to this."),
    404: ("not_found", "Not found."),
    405: ("method_not_allowed", "Method not allowed."),
    409: ("conflict", "The request conflicts with existing data."),
    429: ("too_many_requests", "Too many requests, try again later."),
    503: ("service_unavailable", "Server is busy, try again."),
}


class AppError(Exception):
    """Application error rendered as {error:{code,message,fields?}}."""

    def __init__(
        self,
        code: str,
        message: str,
        status: int,
        fields: dict[str, str] | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.fields = fields
        self.headers = dict(headers) if headers else None


def error_response(
    status: int,
    code: str,
    message: str,
    fields: dict[str, str] | None = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    body = ErrorResponse(error=ErrorBody(code=code, message=message, fields=fields))
    return JSONResponse(
        status_code=status,
        content=body.model_dump(exclude_none=True),
        headers=dict(headers) if headers else None,
    )


def _field_name(loc: tuple[Any, ...]) -> str:
    # Drop the leading source ("body", "query", "path", "header", "cookie").
    parts = [str(p) for p in loc[1:]] if len(loc) > 1 else []
    return ".".join(parts) if parts else "_"


def _clean_message(msg: str) -> str:
    return msg.removeprefix("Value error, ")


async def app_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, AppError)
    return error_response(exc.status, exc.code, exc.message, exc.fields, exc.headers)


async def validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)
    fields: dict[str, str] = {}
    for err in exc.errors():
        fields.setdefault(_field_name(tuple(err["loc"])), _clean_message(str(err["msg"])))
    return error_response(422, "validation_error", "Some fields are invalid.", fields)


async def http_error_handler(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)
    code, message = _STATUS_CODES.get(exc.status_code, ("http_error", "Request failed."))
    headers = dict(exc.headers) if exc.headers else None
    return error_response(exc.status_code, code, message, headers=headers)


async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.error("Unhandled exception on %s %s", request.method, request.url.path, exc_info=exc)
    return error_response(500, "internal_error", "Something went wrong.")


async def operational_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """SQLite "database is locked" (the write lock wait passed busy_timeout) becomes a 503."""
    assert isinstance(exc, OperationalError)
    if "database is locked" in str(exc.orig if exc.orig is not None else exc).lower():
        logger.warning("Database busy on %s %s", request.method, request.url.path)
        code, message = _STATUS_CODES[503]
        return error_response(503, code, message, headers={"Retry-After": "1"})
    return await unhandled_error_handler(request, exc)


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, app_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.add_exception_handler(StarletteHTTPException, http_error_handler)
    app.add_exception_handler(OperationalError, operational_error_handler)
    app.add_exception_handler(Exception, unhandled_error_handler)

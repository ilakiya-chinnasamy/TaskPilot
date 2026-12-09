from rest_framework.views import exception_handler


def _extract_first_message(data):
    if isinstance(data, dict):
        if "detail" in data:
            return str(data["detail"])
        for key, value in data.items():
            msg = _extract_first_message(value)
            if msg:
                return msg if key == "non_field_errors" else f"{key}: {msg}"
    elif isinstance(data, list) and data:
        return _extract_first_message(data[0])
    elif data is not None:
        return str(data)
    return "An error occurred."


def custom_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        return None

    raw_data = response.data
    code = getattr(exc, "default_code", "error")
    detail = _extract_first_message(raw_data)

    payload = {
        "detail": detail,
        "code": str(code),
    }

    if isinstance(raw_data, dict):
        errors = {k: v for k, v in raw_data.items() if k not in ("detail", "code")}
        if errors:
            payload["errors"] = errors
    elif isinstance(raw_data, list):
        payload["errors"] = {"non_field_errors": raw_data}

    response.data = payload
    return response

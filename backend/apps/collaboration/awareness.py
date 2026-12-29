"""Pure-Python lib0 / y-protocols awareness codec for server-side identity enforcement."""

import json

MSG_AWARENESS = 1
ALLOWED_AWARENESS_KEYS = {'cursor', 'lastSelection'}


def read_var_uint(buf: bytes, pos: int) -> tuple[int, int]:
    num = 0
    mult = 1
    length = len(buf)
    while pos < length:
        byte = buf[pos]
        pos += 1
        num += (byte & 0x7F) * mult
        if byte < 0x80:
            return num, pos
        mult *= 128
    raise ValueError('Truncated varUint')


def write_var_uint(num: int) -> bytes:
    if num < 0:
        raise ValueError('varUint must be non-negative')
    out = bytearray()
    while num > 0x7F:
        out.append(0x80 | (num & 0x7F))
        num >>= 7
    out.append(num & 0x7F)
    return bytes(out)


def read_var_bytes(buf: bytes, pos: int) -> tuple[bytes, int]:
    size, pos = read_var_uint(buf, pos)
    end = pos + size
    if end > len(buf):
        raise ValueError('Truncated varBytes')
    return buf[pos:end], end


def write_var_bytes(data: bytes) -> bytes:
    return write_var_uint(len(data)) + data


def read_var_string(buf: bytes, pos: int) -> tuple[str, int]:
    raw, pos = read_var_bytes(buf, pos)
    return raw.decode('utf-8'), pos


def write_var_string(value: str) -> bytes:
    return write_var_bytes(value.encode('utf-8'))


def sanitize_awareness_frame(
    frame: bytes,
    auth_user: dict,
    owned_clocks: dict[int, int],
) -> bytes | None:
    """Validate and rewrite an incoming y-websocket awareness frame.

    Enforces authenticated user identity (prevents impersonation) and strips
    arbitrary client-supplied fields outside ephemeral cursor/selection data.
    """
    try:
        msg_type, pos = read_var_uint(frame, 0)
        if msg_type != MSG_AWARENESS:
            return None
        update_bytes, _ = read_var_bytes(frame, pos)
        count, upos = read_var_uint(update_bytes, 0)
    except (ValueError, UnicodeDecodeError):
        return None

    if count == 0 or count > 20:
        return None

    encoded_entries = bytearray()
    emitted = 0

    for _ in range(count):
        try:
            client_id, upos = read_var_uint(update_bytes, upos)
            clock, upos = read_var_uint(update_bytes, upos)
            state_str, upos = read_var_string(update_bytes, upos)
            state = json.loads(state_str)
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
            return None

        if state is None:
            # Clients may only clear awareness entries they own.
            if client_id not in owned_clocks:
                continue
            owned_clocks.pop(client_id, None)
            encoded_entries.extend(write_var_uint(client_id))
            encoded_entries.extend(write_var_uint(clock))
            encoded_entries.extend(write_var_string('null'))
            emitted += 1
        elif isinstance(state, dict):
            prev_clock = owned_clocks.get(client_id, -1)
            owned_clocks[client_id] = max(prev_clock, clock)
            clean_state: dict = {'user': auth_user}
            for key in ALLOWED_AWARENESS_KEYS:
                if key in state:
                    clean_state[key] = state[key]
            encoded_entries.extend(write_var_uint(client_id))
            encoded_entries.extend(write_var_uint(clock))
            encoded_entries.extend(write_var_string(json.dumps(clean_state, separators=(',', ':'))))
            emitted += 1

    if emitted == 0:
        return None

    payload = write_var_uint(emitted) + bytes(encoded_entries)
    return write_var_uint(MSG_AWARENESS) + write_var_bytes(payload)


def build_removal_awareness_frame(owned_clocks: dict[int, int]) -> bytes | None:
    """Build a null awareness update removing all clientIDs owned by a disconnecting socket."""
    if not owned_clocks:
        return None
    entries = bytearray()
    for client_id, last_clock in owned_clocks.items():
        entries.extend(write_var_uint(client_id))
        entries.extend(write_var_uint(last_clock + 1))
        entries.extend(write_var_string('null'))
    payload = write_var_uint(len(owned_clocks)) + bytes(entries)
    return write_var_uint(MSG_AWARENESS) + write_var_bytes(payload)

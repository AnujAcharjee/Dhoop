import os
from datetime import timedelta

from backend.store import Conflict, utc_now


def reserve_ai_call(store, input_tokens=4000, output_tokens=800):
    """Reserve conservative estimated cost before a model invocation."""
    if store is None:
        return True
    cap = int(os.getenv("DHOOP_AI_DAILY_MICRO_USD", "1000000"))
    call_cap = int(os.getenv("DHOOP_AI_DAILY_CALLS", "200"))
    input_rate = float(os.getenv("DHOOP_AI_INPUT_PER_MILLION", "0.25"))
    output_rate = float(os.getenv("DHOOP_AI_OUTPUT_PER_MILLION", "1.50"))
    charge = int(max(0, input_tokens) * input_rate + max(0, output_tokens) * output_rate + 1)
    now = utc_now()
    key = now.date().isoformat()
    for _ in range(5):
        record = store.get("__system__", "ai_budget", key)
        spent = (record or {}).get("reserved_micro_usd", 0)
        calls = (record or {}).get("calls", 0)
        if spent + charge > cap or calls >= call_cap:
            return False
        try:
            store.put("__system__", "ai_budget", {"id": key, "reserved_micro_usd": spent + charge, "calls": calls + 1, "expires_at": int((now + timedelta(days=30)).timestamp())}, (record or {}).get("version"))
            return True
        except Conflict:
            continue
    return False

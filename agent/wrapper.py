import time

# Global log to store tool calls per run
current_run_log = []

def reset_log():
    global current_run_log
    current_run_log = []

def get_log():
    return current_run_log

def wrapped_tool(tool_name, tool_fn):
    def wrapper(*args, **kwargs):
        log_entry = {
            "tool": tool_name,
            "args": args,
            "kwargs": kwargs,
            "timestamp": time.time(),
            "status": "pending",
            "result": None,
            "error": None
        }
        
        try:
            result = tool_fn(*args, **kwargs)
            log_entry["result"] = result
            log_entry["status"] = "success"
            return result
        except Exception as e:
            log_entry["error"] = str(e)
            log_entry["status"] = "error"
            raise
        finally:
            current_run_log.append(log_entry)
            
    return wrapper

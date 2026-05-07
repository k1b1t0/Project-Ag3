from typing import List
from schemas.models import RunLog, ConnEval

def evaluate_connecting(runs: List[RunLog]) -> ConnEval:
    """
    Evaluates the tool call success rate from the wrapper logs.
    """
    total_calls = 0
    success_calls = 0
    tools_used = {}
    
    for run in runs:
        for tool_call in run.tool_calls:
            total_calls += 1
            if tool_call.get("status") == "success":
                success_calls += 1
                
            tool_name = tool_call.get("tool")
            tools_used[tool_name] = tools_used.get(tool_name, 0) + 1
            
    success_rate = success_calls / total_calls if total_calls > 0 else 0
    
    return ConnEval(
        total_tool_calls=total_calls,
        successful_calls=success_calls,
        failed_calls=total_calls - success_calls,
        tool_call_success_rate=success_rate,
        tools_used=tools_used,
        score=success_rate
    )

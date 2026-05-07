from agent.wrapper import wrapped_tool
import subprocess
import os

def write_file(filename: str, content: str):
    """Writes content to a file."""
    with open(filename, "w") as f:
        f.write(content)
    return f"Successfully wrote to {filename}"

import requests

def run_python(filename: str):
    """Executes a Python script using Piston API."""
    PISTON_API_URL = os.environ.get('PISTON_API_URL', 'http://localhost:2000')
    
    with open(filename, 'r') as f:
        content = f.read()
        
    try:
        response = requests.post(f"{PISTON_API_URL}/api/v2/execute", json={
            "language": "python",
            "version": "3.11.0",
            "files": [{"content": content}]
        }, timeout=5)
        
        result = response.json()
        if 'message' in result:
            raise Exception(result['message'])
            
        run_data = result.get('run', {})
        if run_data.get('code', 0) != 0:
            raise Exception(run_data.get('stderr', 'Unknown error'))
            
        return run_data.get('stdout', '')
    except Exception as e:
        raise Exception(f"Piston API Error: {str(e)}")

# The exported tools dict
tools = {
    "write_file": wrapped_tool("write_file", write_file),
    "run_python": wrapped_tool("run_python", run_python),
}

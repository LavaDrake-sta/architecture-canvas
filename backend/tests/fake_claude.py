"""Stands in for Claude Code in tests: reads the prompt, writes a file, prints stream-json events."""
import json
import sys
from pathlib import Path

prompt = sys.stdin.read()
assert "YOUR JOB" in prompt
Path("hello.py").write_text("print('hello from fake Claude')\n", encoding="utf-8")
events = [
    {"type": "system", "subtype": "init", "model": "fake-model"},
    {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Write", "input": {"file_path": "hello.py"}}]}},
    {"type": "assistant", "message": {"content": [{"type": "text", "text": "Wrote hello.py"}]}},
    {"type": "result", "result": "All good.\n## Report\nDone: hello.py\nNot done: nothing\nProblems: none\nNext steps: more", "is_error": False, "total_cost_usd": 0.01},
]
for e in events:
    print(json.dumps(e), flush=True)

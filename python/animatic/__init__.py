"""Thin Python client for the Animatic REST API (agent/api.ts).

Usage:
    from animatic import AnimaticClient
    client = AnimaticClient("http://127.0.0.1:8787", token="...")
    print(client.health())
    print(client.call_tool("doctor", {}))
    job = client.submit_job("render_final", {"output": "out.mp4"})
    print(client.poll_job(job["jobId"]))
"""
import json
import urllib.request
import urllib.error


class AnimaticError(RuntimeError):
    pass


class AnimaticClient:
    def __init__(self, base_url="http://127.0.0.1:8787", token=None, timeout=120):
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.timeout = timeout

    def _request(self, method, path, body=None):
        data = None
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        if body is not None:
            data = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(self.base_url + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")
            raise AnimaticError(f"HTTP {e.code} {e.reason}: {detail[:400]}") from e
        except urllib.error.URLError as e:
            raise AnimaticError(f"Cannot reach Animatic API at {self.base_url}: {e.reason} (start it with: animatic api)") from e

    def health(self):
        return self._request("GET", "/health")

    def list_tools(self):
        return self._request("GET", "/tools")

    def call_tool(self, name, input=None):
        return self._request("POST", f"/tools/{name}", input or {})

    def submit_job(self, tool, input=None):
        return self._request("POST", "/jobs", {"tool": tool, "input": input or {}})

    def get_job(self, job_id):
        return self._request("GET", f"/jobs/{job_id}")

    def cancel_job(self, job_id):
        return self._request("DELETE", f"/jobs/{job_id}")

    def poll_job(self, job_id, interval=1.0, timeout=1800):
        import time
        deadline = time.time() + timeout
        while time.time() < deadline:
            job = self.get_job(job_id)
            if job.get("status") in ("done", "error", "cancelled"):
                return job
            time.sleep(interval)
        raise AnimaticError(f"Job {job_id} timed out after {timeout}s")


__all__ = ["AnimaticClient", "AnimaticError"]

"""Minimal MCP streamable-HTTP client for the Unreal Editor MCP server.

Usage:
  python ueclient.py tools
  python ueclient.py call <tool_name> <json_args_string_or_@file> [toolset_name]
  python ueclient.py py <python_file>
  python ueclient.py pycode "<python source>"
"""
import json
import sys
import urllib.request
import urllib.error

URL = 'http://127.0.0.1:8000/mcp'
DSH_TOOLSET = 'dsh_control.DshControlTools'


class McpClient(object):
    def __init__(self, url=URL, timeout=300):
        self.url = url
        self.timeout = timeout
        self.session = None
        self._id = 0

    # ---------- transport ----------
    def _post(self, payload):
        data = json.dumps(payload).encode('utf-8')
        req = urllib.request.Request(self.url, data=data, method='POST')
        req.add_header('Content-Type', 'application/json')
        req.add_header('Accept', 'application/json, text/event-stream')
        if self.session:
            req.add_header('Mcp-Session-Id', self.session)
        try:
            resp = urllib.request.urlopen(req, timeout=self.timeout)
        except urllib.error.HTTPError as e:
            raise RuntimeError('HTTP %s: %s' % (e.code, e.read().decode('utf-8', 'replace')[:4000]))
        sid = resp.headers.get('Mcp-Session-Id')
        if sid:
            self.session = sid
        ctype = (resp.headers.get('Content-Type') or '').lower()
        body = resp.read()
        if not body:
            return None
        text = body.decode('utf-8', 'replace')
        if 'text/event-stream' in ctype:
            out = []
            for chunk in text.split('\n\n'):
                data_lines = [ln[5:].strip() for ln in chunk.splitlines() if ln.startswith('data:')]
                if data_lines:
                    out.append('\n'.join(data_lines))
            if not out:
                return None
            return json.loads(out[-1])
        return json.loads(text)

    def _request(self, method, params=None):
        self._id += 1
        msg = {'jsonrpc': '2.0', 'id': self._id, 'method': method}
        if params is not None:
            msg['params'] = params
        result = self._post(msg)
        if result is None:
            raise RuntimeError('empty response for %s' % method)
        if 'error' in result:
            raise RuntimeError('MCP error on %s: %s' % (method, json.dumps(result['error'], ensure_ascii=False)))
        return result.get('result')

    def _notify(self, method, params=None):
        msg = {'jsonrpc': '2.0', 'method': method}
        if params is not None:
            msg['params'] = params
        self._post(msg)

    # ---------- api ----------
    def initialize(self):
        res = self._request('initialize', {
            'protocolVersion': '2025-06-18',
            'capabilities': {},
            'clientInfo': {'name': 'dsh-direct', 'version': '1.0'},
        })
        self._notify('notifications/initialized')
        return res

    def list_tools(self):
        return self._request('tools/list')

    def call(self, name, arguments):
        return self._request('tools/call', {'name': name, 'arguments': arguments})

    # ---------- helpers ----------
    def call_toolset(self, toolset, tool, arguments):
        return self.call('call_tool', {
            'toolset_name': toolset,
            'tool_name': tool,
            'arguments': arguments,
        })

    def run_python(self, code):
        """Execute python inside the editor via the dsh_control toolset."""
        res = self.call_toolset(DSH_TOOLSET, 'run_python', {'code': code})
        return res


def flatten_text(result):
    """Turn an MCP CallToolResult into plain text."""
    parts = []
    if isinstance(result, dict):
        if 'content' in result:
            for item in result.get('content') or []:
                if isinstance(item, dict):
                    if item.get('type') == 'text':
                        parts.append(item.get('text') or '')
                    else:
                        parts.append(json.dumps(item, ensure_ascii=False))
        elif 'structuredContent' in result:
            parts.append(json.dumps(result['structuredContent'], ensure_ascii=False, indent=2))
        else:
            parts.append(json.dumps(result, ensure_ascii=False, indent=2))
        if result.get('isError'):
            parts.append('[isError=true]')
    else:
        parts.append(json.dumps(result, ensure_ascii=False, indent=2))
    return '\n'.join(parts)


def main(argv):
    cli = McpClient()
    cli.initialize()
    if not argv:
        print('usage: tools | call | py | pycode', file=sys.stderr)
        return 2
    cmd = argv[0]
    if cmd == 'tools':
        print(json.dumps(cli.list_tools(), ensure_ascii=False, indent=2))
        return 0
    if cmd == 'desc':
        print(flatten_text(cli.call('describe_toolset', {'toolset_name': argv[1]})))
        return 0
    if cmd == 'call':
        name = argv[1]
        raw = argv[2]
        if raw.startswith('@'):
            raw = open(raw[1:], 'r', encoding='utf-8').read()
        args = json.loads(raw)
        toolset = argv[3] if len(argv) > 3 else None
        if toolset:
            res = cli.call_toolset(toolset, name, args)
        else:
            res = cli.call(name, args)
        print(flatten_text(res))
        return 0
    if cmd == 'py':
        code = open(argv[1], 'r', encoding='utf-8').read()
        print(flatten_text(cli.run_python(code)))
        return 0
    if cmd == 'pycode':
        print(flatten_text(cli.run_python(argv[1])))
        return 0
    print('unknown command: %s' % cmd, file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

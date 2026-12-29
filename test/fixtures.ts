import { createServer } from 'node:http'

const PAGES: Record<string, string> = {
  '/tall': '<body style="height:5000px">hi</body>',
  '/textarea': '<body style="height:5000px"><textarea id="t"></textarea></body>',
  '/editable': '<body style="height:5000px"><div id="e" contenteditable></div></body>',
  '/shadow': '<body style="height:5000px"><div id="h"></div></body>',
  // No test query, nor any prefix of one, may appear here: find is incremental.
  '/find': `<body>
      <div style="height:2000px">top</div>
      <p id="needle">findmethistext</p>
      <div style="height:2000px">bottom</div>
    </body>`,
  '/pointer': `<body style="height:5000px">
      <button id="p">skip</button>
      <script>
        document.getElementById('p').addEventListener('pointerdown', () => {
          document.title = 'pointer-seen'
        })
      </script>
    </body>`,
  '/pane': `<body style="margin:0;height:100vh;overflow:hidden">
      <div id="pane" style="height:100vh;overflow-y:auto" tabindex="0">
        <div style="height:5000px">pane content</div>
      </div>
    </body>`,
  '/panes': `<body style="margin:0;display:flex;height:100vh;overflow:hidden">
      <div id="left" style="width:150px;overflow-y:auto"><div style="height:5000px">left</div></div>
      <div id="right" style="flex:1;overflow-y:auto"><div style="height:5000px">right</div></div>
    </body>`,
  '/pager': `<body style="height:3000px">
      <p>An article. <a href="/pager-more">Learn more</a></p>
      <nav><a href="/pager-next">Next</a></nav>
      <a href="/pager-hidden" style="display:none">Next</a>
    </body>`,
  '/pager-zh': `<body style="height:3000px">
      <a href="/pager-home">首页</a>
      <a href="/pager-prev">上一页</a>
      <a href="/pager-next">下一页</a>
    </body>`,
  '/pager-link': `<head><link rel="next" href="/pager-next"></head>
    <body style="height:3000px"><a href="/pager-anchor">Next</a></body>`,
  '/pager-none': `<body style="height:3000px">
      <a href="/tall">Contact</a>
      <script>
        document.addEventListener('keydown', e => {
          if (e.key === ']') document.title += ']'
        })
      </script>
    </body>`,
  '/fields': `<body style="height:3000px">
      <input id="off" disabled>
      <input id="locked" readonly>
      <input id="gone" style="display:none">
      <input id="a"><textarea id="b"></textarea><input id="c">
    </body>`,
  '/links': `<body style="height:5000px">
      <a id="a1" href="/tall">one</a>
      <a id="a2" href="/textarea">two</a>
      <button id="b1" onclick="document.title='clicked'">three</button>
    </body>`,
  '/row': `<body style="height:5000px"><div>
      <a href="/tall"><span style="display:inline-block;width:40px;height:40px"></span></a>
      <a href="/tall">name</a>
      <a href="/textarea">other</a>
    </div></body>`,
  '/scripted': `<body style="height:5000px">
      <div style="cursor:pointer"><a href="/tall">inner</a></div>
      <div id="card" style="cursor:pointer"><span>card</span></div>
      <script>
        document.getElementById('card').addEventListener('click', () => {
          document.title = 'clicked'
        })
      </script>
    </body>`,
  '/focusable': `<body style="height:5000px">
      <div tabindex="0">
        <a href="/tall">page</a>
        <div tabindex="0"><div id="row" style="cursor:pointer">row</div></div>
      </div>
      <script>
        document.getElementById('row').addEventListener('click', () => {
          document.title = 'clicked'
        })
      </script>
    </body>`,
  '/covered': `<body style="height:5000px">
      <a href="/tall">under</a>
      <div style="position:fixed;inset:0;background:#fff">
        <button onclick="document.title='top'">close</button>
      </div>
    </body>`,
  '/combobox': '<body style="height:5000px"><input id="c" role="combobox" aria-expanded="true"></body>',
  '/framed-links': `<body style="height:5000px">
      <iframe src="/links" style="width:400px;height:300px;margin:80px 0 0 60px"></iframe>
    </body>`,
  '/hover': `<body style="height:5000px">
      <a href="/tall" onmouseover="document.title='hovered'">menu</a>
    </body>`,
  '/switch': `<body style="height:5000px">
      <label style="display:inline-block;padding:10px">
        <input type="checkbox" id="c" style="display:none"><span>toggle</span>
      </label>
    </body>`,
  '/framed': `<body style="height:5000px">
      <iframe id="f" src="/textarea" style="width:300px;height:200px"></iframe>
    </body>`,
  '/cmdk': `<body style="height:5000px"><div id="out"></div><script>
      document.addEventListener('keydown', e => {
        if (e.metaKey && e.key === 'k') {
          e.preventDefault()
          document.getElementById('out').textContent = 'page-saw-it'
        }
      })
    </script></body>`,
  '/steals': `<body style="height:5000px"><input id="s">
      <script>document.getElementById('s').focus()</script></body>`,
  '/focusfight': `<body style="height:5000px">
      <input id="trap">
      <script>
        document.addEventListener('focusin', e => {
          if (e.target.id !== 'trap') setTimeout(() => document.getElementById('trap').focus(), 0)
        }, true)
      </script>
    </body>`,
  '/refocus': `<body style="height:5000px">
      <input id="trap">
      <script>setInterval(() => document.getElementById('trap').focus(), 50)</script>
    </body>`,
  '/shortcuts': `<body style="height:5000px">
      <input id="site-search">
      <script>
        document.addEventListener('keydown', e => {
          const t = e.target
          const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' ||
            t.isContentEditable)
          if (!typing && e.key === 's') document.getElementById('site-search').focus()
        })
      </script>
    </body>`,
  '/twice': `<body>
      <div style="height:1500px">top</div>
      <p id="one">alpha marker</p>
      <div style="height:1500px">mid</div>
      <p id="two">beta marker</p>
      <div style="height:1500px">end</div>
    </body>`,
  '/visual': '<body><p id="v">one two three four</p><p>second line here</p></body>',
  '/dotted': `<body>
      <p>İstanbul</p>
      <div style="height:1500px">top</div>
      <p id="one">alpha marker</p>
    </body>`,
  '/blocks': `<body style="height:3000px">
      <div style="height:1200px">top</div>
      <p>abc</p>
      <p>def</p>
      <div style="height:1200px">tail</div>
    </body>`,
  '/hidden': `<body style="height:3000px">
      <div style="height:1200px">top</div>
      <div style="display:none">hiddenword</div>
      <p>visible</p>
    </body>`,
  '/awkward': `<body>
      <div style="height:2000px">top</div>
      <p id="split">wo<span>rd</span>break</p>
      <p id="meta">cost is $5.00 (approx) [sic] a+b*c</p>
      <div style="height:2000px">bottom</div>
    </body>`,
}

export async function serveFixtures(): Promise<{ base: string; stop(): Promise<void> }> {
  let generation = 0
  const server = createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0] ?? ''
    if (path === '/cache-probe.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' })
      res.end(`document.title = 'generation-${++generation}'`)
      return
    }
    if (path === '/cache-probe') {
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' })
      res.end('<!doctype html><body><script src="/cache-probe.js"></script></body>')
      return
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><html>${PAGES[path] ?? '<body>not found</body>'}</html>`)
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0
  return {
    base: `http://127.0.0.1:${port}`,
    stop: () => new Promise<void>(r => server.close(() => r())),
  }
}

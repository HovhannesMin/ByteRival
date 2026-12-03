import type { CSSProperties } from 'react'
import './neural-decoration.css'

const nodes = [[20, 164], [89, 111], [145, 164], [192, 92], [221, 215],
  [283, 149], [329, 69], [368, 192], [302, 253], [132, 252], [43, 244], [257, 34]] as const
const connections = [[0, 1], [0, 10], [1, 2], [1, 3], [2, 3], [2, 4], [2, 9],
  [3, 5], [3, 11], [4, 5], [4, 8], [4, 9], [5, 6], [5, 7], [6, 7], [6, 11],
  [7, 8], [9, 10]] as const

export function NeuralConstellation({ className }: { className: string }) {
  return <svg className={'neural-constellation ' + className} viewBox="0 0 392 284" aria-hidden="true" focusable="false">
    <g className="neural-edges">{connections.map(([a, b], index) => {
      const [x1, y1] = nodes[a]
      const [x2, y2] = nodes[b]
      return <g className={index % 3 === 0 ? 'neural-trace-extra' : undefined} key={index}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} />
        {index % 3 === 1 && <line className="neural-trace" style={{ '--neural-step': index } as CSSProperties}
          x1={x1} y1={y1} x2={x2} y2={y2} pathLength="100" />}
      </g>
    })}</g>
    {nodes.map(([x, y], index) => <g key={index} className={'neural-dot' + (index % 3 === 0 ? ' neural-trace-extra' : '')}
      transform={'translate(' + x + ' ' + y + ')'} style={{ '--neural-step': index } as CSSProperties}>
      <circle className="neural-node-ring" r={index % 3 === 1 ? 10 : 7} />
      <circle r={index % 3 === 1 ? 3.6 : 2.4} />
    </g>)}
  </svg>
}

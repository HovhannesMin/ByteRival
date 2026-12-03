import type { CSSProperties } from 'react'
import { Avatar } from './ui'
import { AuroraWaveCanvas } from './aurora-wave-canvas'
import { NeuralConstellation } from './neural-decoration'

const code = 'ByteRival'
const binary = Array.from(code, (character) => character.charCodeAt(0).toString(2).padStart(8, '0'))
const hex = Array.from(code, (character) => character.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()).join(' ')
const streams = [binary, binary.slice(4), [...binary.slice(2), ...binary.slice(0, 2)], binary.slice(0, 7)]
const characters = [{ id: 0, size: 128 }, { id: 2, size: 118 }, { id: 30, size: 84 }, { id: 5, size: 102 }]

export function NeuralDigitalArenaBackground({ id, active }: { id: string; active: boolean }) {
  return <div className="neural-environment" id={id} aria-hidden="true">
    <div className="neural-field" />
    <div className="neural-grid" />
    <div className="neural-streams">
      {streams.map((stream, i) => <div className="neural-bits" key={i} style={{ '--stream': i } as CSSProperties}>
        {stream.map((byte, j) => <span key={j}>{byte}</span>)}
      </div>)}
    </div>
    <AuroraWaveCanvas className="neural-arena-waves" active={active} wide />
    <NeuralConstellation className="neural-byte-network" />
    <NeuralConstellation className="neural-rival-network" />
    <div className="neural-brand-field neural-brand-byte"><span>{'{ }'}</span><strong>BYTE</strong><code>{hex}</code></div>
    <div className="neural-brand-field neural-brand-rival"><strong>RIVAL</strong></div>
    {characters.map(({ id: character, size }, index) => <div key={character}
      className={'neural-character neural-character-' + index}><Avatar value={character} size={size} /></div>)}
  </div>
}

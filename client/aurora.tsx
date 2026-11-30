import { BrandLogo } from './brand'

export function AuroraArtwork({ mark = false }: { mark?: boolean }) {
  return (
    <div className="aurora-artwork" aria-hidden="true">
      <img src="/brand/aurora-field.svg" alt="" width="800" height="530" />
      {mark && <div className="aurora-core"><BrandLogo symbol animated /></div>}
    </div>
  )
}

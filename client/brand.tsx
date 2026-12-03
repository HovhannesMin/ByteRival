import { Link } from 'react-router-dom'

export function BrandLogo({ symbol = false, animated = false }: { symbol?: boolean; animated?: boolean }) {
  if (symbol && animated) return <img className="brand-symbol animated-brand" src="/brand/byterival-loading.svg" width="56" height="60" alt="" />
  return (
    <span className={symbol ? 'brand-symbol brand-pair' : 'brand-lockup brand-pair'} aria-hidden="true">
      <img className="brand-day" src={symbol ? '/brand/byterival-symbol-light.svg' : '/brand/byterival-logo-light.svg'} width={symbol ? 56 : 147} height={symbol ? 60 : 48} alt="" />
      <img className="brand-night" src={symbol ? '/brand/byterival-symbol.svg' : '/brand/byterival-logo-dark.svg'} width={symbol ? 56 : 147} height={symbol ? 60 : 48} alt="" />
    </span>
  )
}

export function Brand({ to = '/' }: { to?: string }) {
  return <Link className="brand" aria-label="ByteRival" to={to}><BrandLogo /></Link>
}

export function BrandLoading({ children }: { children: string }) {
  return <div className="center-screen brand-loading" role="status"><BrandLogo symbol animated />{children}</div>
}

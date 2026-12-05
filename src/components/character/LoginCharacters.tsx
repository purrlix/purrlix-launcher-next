type Part = readonly [x: number, y: number, w: number, h: number, depth: number, u: number, v: number]

function Figure({ slim = false }: { slim?: boolean }) {
  const skin = slim ? '/purrlix-alex.png' : '/purrlix-steve.png'
  const arm = slim ? 3 : 4
  const parts: readonly Part[] = [
    [4, 19, 4, 12, 4, 16, 48], [0, 19, 4, 12, 4, 0, 16],
    [8, 8, arm, 12, 4, 32, 48], [0, 8, 8, 12, 4, 16, 16],
    [-arm, 8, arm, 12, 4, 40, 16], [0, 0, 8, 8, 8, 0, 0],
  ]
  function face(u: number, v: number, w: number, h: number, transform: string, shade = 0) {
    return <g transform={transform}>
      <svg width={w} height={h} overflow="hidden">
        <image href={skin} x={-u} y={-v} width="64" height="64" />
      </svg>
      {shade > 0 && <rect width={w} height={h} fill="#170f31" opacity={shade} />}
    </g>
  }
  return <g className="purrlix-login-figure">
    {parts.map(([x, y, w, h, d, u, v], index) => {
      const tx = x
      const ty = y + x * .13
      return <g key={index}>
        {face(u + d, v, w, d, `matrix(1 .13 .48 -.26 ${tx} ${ty})`)}
        {face(u + d + w, v + d, d, h, `matrix(.48 -.26 0 1 ${tx + w} ${ty + w * .13})`, .27)}
        {face(u + d, v + d, w, h, `matrix(1 .13 0 1 ${tx} ${ty})`)}
      </g>
    })}
  </g>
}

export function LoginCharacters() {
  return (
    <svg className="purrlix-login-characters" viewBox="0 0 322 315" role="img" aria-label="Steve and Alex">
      <ellipse cx="98" cy="278" rx="64" ry="12" fill="#130c28" opacity=".42" />
      <ellipse cx="232" cy="261" rx="61" ry="11" fill="#130c28" opacity=".35" />
      <g transform="translate(192 24) scale(7.3)"><Figure slim /></g>
      <g transform="translate(62 32) scale(7.65)"><Figure /></g>
    </svg>
  )
}

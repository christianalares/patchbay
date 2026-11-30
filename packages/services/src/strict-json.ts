// Preserve lexical evidence that JSON.parse discards. Used only by bounded workers.
export function parseStrictJson(text: string, maxDepth = 128, maxValues = Infinity): unknown {
  let offset = 0
  let remaining = maxValues
  function fail(): never {
    throw new Error('Invalid strict JSON')
  }
  function whitespace() {
    while (/[\x20\t\r\n]/.test(text[offset] ?? '!')) {
      offset += 1
    }
  }
  function string(): string {
    const start = offset
    offset += 1
    let ended = false
    while (offset < text.length) {
      const char = text[offset]
      offset += 1

      if (char === '"') {
        ended = true
        break
      }

      if (char === '\\') {
        offset += 1
      }
    }
    if (!ended) {
      fail()
    }
    const value: unknown = JSON.parse(text.slice(start, offset))
    if (typeof value !== 'string') {
      fail()
    }
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index)
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = value.charCodeAt(index + 1)
        if (!(next >= 0xdc00 && next <= 0xdfff)) {
          fail()
        }
        index += 1
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        fail()
      }
    }

    return value
  }
  function value(depth: number): unknown {
    remaining--
    if (depth > maxDepth || remaining < 0) {
      fail()
    }
    whitespace()
    const char = text[offset]

    if (char === '"') {
      return string()
    }

    if (char === '{' || char === '[') {
      offset += 1
      const entries: [string, unknown][] = []
      const items: unknown[] = []
      const keys = new Set<string>()
      const end = char === '{' ? '}' : ']'
      whitespace()
      if (text[offset] !== end) {
        for (;;) {
          whitespace()
          if (char === '{') {
            if (text[offset] !== '"') {
              fail()
            }
            const key = string()
            if (keys.has(key)) {
              fail()
            }
            keys.add(key)
            whitespace()
            if (text[offset] !== ':') {
              fail()
            }
            offset += 1
            entries.push([key, value(depth + 1)])
          } else {
            items.push(value(depth + 1))
          }
          whitespace()

          if (text[offset] !== ',') {
            break
          }

          offset += 1
        }
      }
      if (text[offset] !== end) {
        fail()
      }
      offset += 1

      return char === '{' ? Object.fromEntries(entries) : items
    }

    for (const [token, literal] of [
      ['true', true],
      ['false', false],
      ['null', null],
    ] as const) {
      if (text.startsWith(token, offset)) {
        offset += token.length

        return literal
      }
    }
    const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(offset))?.[0]
    if (!number || !Number.isFinite(Number(number))) {
      fail()
    }
    offset += number.length

    return Number(number)
  }
  const parsed = value(0)
  whitespace()
  if (offset !== text.length) {
    fail()
  }

  return parsed
}

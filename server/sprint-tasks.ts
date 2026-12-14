import { randomInt } from 'node:crypto'
import type { Card } from '../shared/sprint'

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0)
const tasks: [
  string,
  string,
  number,
  string,
  string,
  (a: number[]) => number,
][] = [
  [
    'Signal sum',
    'Ազդանշանների գումար',
    100,
    'Sum all elements.',
    'Գտեք բոլոր տարրերի գումարը։',
    sum,
  ],
  [
    'Peak gap',
    'Ծայրակետեր',
    100,
    'Subtract the minimum from the maximum.',
    'Մեծագույն տարրից հանեք փոքրագույնը։',
    (a) => Math.max(...a) - Math.min(...a),
  ],
  [
    'Even energy',
    'Զույգ թվեր',
    100,
    'Sum only the even values.',
    'Գումարեք միայն զույգ արժեքները։',
    (a) => sum(a.filter((x) => x % 2 === 0)),
  ],
  [
    'Alternating pulse',
    'Հերթագայող իմպուլս',
    100,
    'Add the first value, subtract the second, then alternate signs.',
    'Առաջին թվից հանեք երկրորդը, գումարեք երրորդը և այդպես շարունակ։',
    (a) => sum(a.map((x, i) => (i % 2 ? -x : x))),
  ],
  [
    'Position weights',
    'Դիրքային կշիռներ',
    100,
    'Multiply each value by its one-based position and sum the products.',
    'Յուրաքանչյուր թիվ բազմապատկեք իր հերթական համարով՝ սկսած 1-ից։ Գումարեք արտադրյալները։',
    (a) => sum(a.map((x, i) => x * (i + 1))),
  ],
  [
    'XOR relay',
    'XOR շղթա',
    250,
    'Find the bitwise XOR of all values.',
    'Հաշվեք բոլոր թվերի բիթային XOR-ը։',
    (a) => a.reduce((r, x) => r ^ x, 0),
  ],
  [
    'Elevation',
    'Վերելք',
    250,
    'Sum the positive differences between each element and its predecessor.',
    'Գումարեք հաջորդական տարրերի միայն դրական աճերը։',
    (a) => sum(a.slice(1).map((x, i) => Math.max(0, x - a[i]))),
  ],
  [
    'Neighbour pairs',
    'Հարևան զույգեր',
    250,
    'Find the largest product of two adjacent elements.',
    'Գտեք հարևան երկու տարրերի ամենամեծ արտադրյալը։',
    (a) => Math.max(...a.slice(1).map((x, i) => x * a[i])),
  ],
  [
    'Window scan',
    'Սահող պատուհան',
    250,
    'Find the largest sum of four consecutive values.',
    'Գտեք չորս հաջորդական տարրերի առավելագույն գումարը։',
    (a) => Math.max(...a.slice(3).map((_, i) => sum(a.slice(i, i + 4)))),
  ],
  [
    'Balance point',
    'Հավասարակշռություն',
    250,
    'Split into two non-empty contiguous parts. Minimize the absolute difference of their sums.',
    'Բաժանեք երկու ոչ դատարկ հաջորդական մասերի։ Գտեք գումարների բացարձակ տարբերության նվազագույն արժեքը։',
    (a) =>
      Math.min(
        ...a
          .slice(1)
          .map((_, i) => Math.abs(2 * sum(a.slice(0, i + 1)) - sum(a))),
      ),
  ],
  [
    'Inversions',
    'Ինվերսիաներ',
    500,
    'Count pairs i < j where a[i] > a[j].',
    'Հաշվեք i < j և a[i] > a[j] պայմաններին բավարարող զույգերը։',
    (a) => sum(a.map((x, i) => a.slice(i + 1).filter((y) => x > y).length)),
  ],
  [
    'Skip a beat',
    'Մեկ քայլ բաց թող',
    500,
    'Maximize the sum of a subset of elements with no adjacent indices.',
    'Գտեք ոչ հարևան դիրքերից ընտրված տարրերի առավելագույն գումարը։',
    (a) => {
      let prev = 0,
        best = 0
      for (const x of a) [prev, best] = [best, Math.max(best, prev + x)]
      return best
    },
  ],
  [
    'Ascending orbit',
    'Աճող ուղեծիր',
    500,
    'Find the length of the longest strictly increasing subsequence. Gaps are allowed.',
    'Գտեք ամենաերկար խիստ աճող ենթահաջորդականության երկարությունը։ Կարելի է տարրեր բաց թողնել։',
    (a) => {
      const dp: number[] = []
      a.forEach((x, i) =>
        dp.push(1 + Math.max(0, ...dp.filter((_, j) => a[j] < x))),
      )
      return Math.max(...dp)
    },
  ],
  [
    'Modulo windows',
    'Մնացորդներ',
    500,
    'Count non-empty contiguous subarrays whose sum is divisible by 7.',
    'Հաշվեք այն ոչ դատարկ անընդհատ ենթազանգվածները, որոնց գումարը բաժանվում է 7-ի։',
    (a) => {
      const counts = [1, 0, 0, 0, 0, 0, 0]
      let r = 0,
        n = 0
      for (const x of a) {
        r = (r + x) % 7
        n += counts[r]++
      }
      return n
    },
  ],
]
export const rounds = tasks.map(([title, hy, points]) => ({
  title,
  hy,
  points,
}))
export function makeCard(index: number): { card: Card; answer: string } {
  const [title, hy, points, text, am, solve] = tasks[index]
  const lines: string[] = [],
    results: number[] = []
  for (let i = 0; i < 3; i++) {
    const a = Array.from(
      { length: (points === 100 ? 6 : points === 250 ? 12 : 24) + i },
      () => randomInt(1, 99),
    )
    lines.push(a.length + ' ' + a.join(' '))
    results.push(solve(a))
  }
  return {
    card: { title, hy, points, text, am, input: lines.join('\n') },
    answer: results.join(' '),
  }
}

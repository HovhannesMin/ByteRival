import type { ExecutionLanguage } from './execution-provider'

export function isPracticeInput(text:string) {
  return text.length<=48 && /^[ \t]*-?(?:0|[1-9]\d{0,4}|100000)[ \t]+-?(?:0|[1-9]\d{0,4}|100000)[ \t\r\n]*$/.test(text)
}
export function isPracticeOutput(text:string) {
  return text.length<=40 && /^(?:-?\d{1,18}|READY|WAIT)$/.test(text.trim())
}
export function practiceTemplate(language:ExecutionLanguage,words=false,expression=words?'a == b':'a + b') {
  if(language==='Python')return 'a, b = map(int, input().split())\nresult = '+expression+'\nprint('+
    (words?'"READY" if result else "WAIT"':'result')+')\n'
  const cpp=language==='C++'
  return (cpp?'#include <iostream>\n#include <cstdlib>\nusing std::abs;\nint main() {':'#include <stdio.h>\n#include <stdlib.h>\n#define abs llabs\nint main(void) {')+
    '\n    long long a, b;\n    '+(cpp?'if (!(std::cin >> a >> b)) return 1;':'if (scanf("%lld%lld", &a, &b) != 2) return 1;')+
    '\n    long long result = '+expression+';\n    '+
    (cpp?'std::cout << '+(words?'(result ? "READY" : "WAIT")':'result')+' << "\\n";':
      words?'puts(result ? "READY" : "WAIT");':'printf("%lld\\n", result);')+
    '\n    return 0;\n}\n'
}

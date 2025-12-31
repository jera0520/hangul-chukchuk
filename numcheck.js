/* 숫자 확인 모듈 (브라우저·Node 공용 ES 모듈, 외부 의존 없음)
 * AI가 쓴 개요의 숫자·날짜·시각·요일을 사용자 메모(sources)와 대조한다.
 * 원칙: 근거 없는 숫자와 틀린 주장을 '메모에 있음'으로 세지 않는다(애매하면 unknown).
 */

const DOW = ['일', '월', '화', '수', '목', '금', '토'];

const UNIT_LIST = [
  '학년도', '퍼센트', '페이지', '개월간', '개월', '시간', '회차', '차례', '종류',
  '가지', '마리', '상자', '박스', '세트', '켤레', '세대', '가구', '학급', '항목',
  '품목', '과목', '작품', '기관', '단체', '마을', '인분', '개소', '개국', '개교',
  '개팀', '개사', '개동', '차시', '일차', '주간', '일간', '년간', '월간', '분간',
  '달간', '초간', '학기', '학년',
  '억원', '만원', '천원', '백원',
  'km', 'cm', 'mm', 'kg', 'mg', 'ml', '㎡', 'm²', '℃',
  '원', '명', '인', '개', '대', '회', '번', '차', '건', '곳', '종', '장', '쪽',
  '권', '부', '팀', '반', '조', '층', '분', '초', '주', '일', '년', '점', '%', '배',
  '호', '동', '칸', '줄', '편', '곡', '병', '잔', '봉', '포', '벌', '채', '식',
  '도', '평', 'm', 'g', 'L',
];
const UNIT_RE_SRC = UNIT_LIST.map(u => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

const NATIVE_DET = {
  한: 1, 두: 2, 세: 3, 석: 3, 네: 4, 넉: 4,
  다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10,
};
const NATIVE_NOUN = {
  하나: 1, 둘: 2, 셋: 3, 넷: 4,
  다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10,
};
const NATIVE_COUNTERS = [
  '개월', '시간', '회차', '차례', '종류', '가지', '마리', '상자', '박스', '세트',
  '켤레', '세대', '가구', '학급', '차시',
  '명', '개', '대', '번', '회', '건', '곳', '종', '장', '쪽', '권', '부',
  '팀', '반', '조', '층', '분', '주', '달', '병', '잔', '봉', '포',
  '벌', '채', '동', '호', '칸', '줄', '편', '곡', '점', '배', '시',
];
const NATIVE_COUNTER_RE = NATIVE_COUNTERS.join('|');
// 1음절 관형사(한·두·세·석·네·넉·열)와 붙여 썼을 때 일반 낱말과 겹치는 단위
const NATIVE_SPACE_REQUIRED_COUNTERS = new Set([
  '부', '편', '포', '종', '조', '건', '층', '분', '시', '쪽',
  '동', '호', '반', '병', '채', '점', '곡', '줄', '칸', '회', '배',
]);
const NATIVE_NO_SPACE_BLOCK = new Set([
  '세부', '두부', '한편', '한층', '세대', '세일', '세포', '세종', '두건',
  '열병', '세분', '한인', '세인', '한일', '한시', '한쪽', '한배', '세배',
  '네모', '열차', '두루', '열린',
]);
const PARTICLE_RE = /^(?:에서|에게|한테|부터|까지|보다|마다|대로|처럼|같이|하고|이며|이고|이라|이다|으로|이나|이랑|정도|가량|이상|이하|미만|초과|남짓|짜리|로는|에는|에도|과는|와는|은|는|이|가|을|를|의|에|로|도|만|씩|뿐|과|와|랑|나|여|및|등)(?=$|[\s.,;:!?()[\]<>~·/'"“”‘’\-–—])/;

const SCALE_VAL = { 억: 1e8, 만: 1e4, 천: 1e3, 백: 1e2 };

const ROW_COUNT_UNITS = new Set(['회', '종', '건', '항목', '품목', '과정', '과목']);
const ROW_COUNT_NOUN_RE = /^\s*(?:과정|항목|품목|과목|분야|부문|단계|종목|사업|활동|프로그램|주제|과제|내용|기관|단체|팀|영역|분과|코너|부스|세션|강좌|교실|메뉴|코스|종류|가지)(?=$|[\s.,;:!?()[\]~·/]|은|는|이|가|을|를|의|에|로|도|만|과|와|별|씩)/;
const ORDINAL_UNITS = new Set(['회', '차', '차시', '일차']);

function toHalfWidth(s) {
  return String(s || '')
    .replace(/[\uFF10-\uFF19]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\uFF0C/g, ',')
    .replace(/\uFF0E/g, '.')
    .replace(/\uFF1A/g, ':')
    .replace(/\uFF5E/g, '~')
    .replace(/\uFF0D/g, '-')
    .replace(/\u3000/g, ' ');
}

function stripMaskTokens(s) {
  return s.replace(/\[[가-힣]+\d+\]/g, ' ');
}

function stripOutlineMarkup(s) {
  return s
    .replace(/^\[(?:소제목\d*|제목줄)\]\s*/, '')
    .replace(/\[(?:사진(?:\s*\d+)?|원본\s*\d+|빈줄|쪽나눔)\]/g, ' ')
    .replace(/\*\*/g, '');
}

function isHangul(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (c >= 0xAC00 && c <= 0xD7A3) || (c >= 0x3131 && c <= 0x318E);
}

function isBoundaryAfter(str, idx) {
  if (idx >= str.length) return true;
  const ch = str[idx];
  if (!isHangul(ch) && !/[A-Za-z0-9]/.test(ch)) return true;
  return PARTICLE_RE.test(str.slice(idx));
}

function isBoundaryBefore(str, idx) {
  if (idx <= 0) return true;
  const ch = str[idx - 1];
  return !isHangul(ch) && !/[A-Za-z0-9]/.test(ch);
}

function canonUnit(u) {
  if (!u) return '';
  const t = u.trim();
  if (t === '회차' || t === '차례' || t === '번') return '회';
  if (t === '인') return '명';
  if (t === '종류' || t === '가지') return '종';
  if (t === '달' || t === '개월간' || t === '달간') return '개월';
  if (t === '일간') return '일';
  if (t === '주간') return '주';
  if (t === '년간') return '년';
  if (t === '분간') return '분';
  if (t === '초간') return '초';
  if (t === '퍼센트') return '%';
  if (t === '페이지') return '쪽';
  return t;
}

const THING_UNITS = new Set(['대', '장', '권', '병', '상자', '벌', '켤레']);
function unitsCompatible(u1, u2) {
  if (!u1 || !u2) return true;
  const a = canonUnit(u1), b = canonUnit(u2);
  if (a === b) return true;
  // 물건은 「찜기 4개」와 「찜기 4대」처럼 섞어 쓴다
  return (a === '개' && THING_UNITS.has(b)) || (b === '개' && THING_UNITS.has(a));
}

function roundClean(n) {
  return Math.round(n * 1e9) / 1e9;
}

function round1(n) {
  return Math.round((n + Number.EPSILON) * 10) / 10;
}

function numEq(a, b) {
  return typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9;
}

function fmtNum(n) {
  if (!Number.isFinite(n)) return String(n);
  const clean = roundClean(n);
  if (Number.isInteger(clean)) return clean.toLocaleString('en-US');
  const parts = String(clean).split('.');
  return Number(parts[0]).toLocaleString('en-US') + '.' + parts[1];
}

function fmtTime(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

function fmtUnitSuffix(u) {
  const cu = canonUnit(u);
  return cu || u || '';
}

function validDate(y, m, d) {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function getDow(y, m, d) {
  return DOW[new Date(y, m - 1, d).getDay()];
}

function parseUnitAfter(str, pos, allowSpace) {
  const rest = str.slice(pos);
  const sp = rest.match(/^\s*/)[0];
  if (sp.length > 0 && !allowSpace) return { unit: '', end: pos };
  const after = rest.slice(sp.length);
  const re = new RegExp(`^(${UNIT_RE_SRC})`);
  const m = after.match(re);
  if (!m) return { unit: '', end: pos };
  const u = m[1];
  const endIdx = pos + sp.length + u.length;
  if (/^[A-Za-z]+$/.test(u) && /[A-Za-z]/.test(str[endIdx] || '')) {
    return { unit: '', end: pos };
  }
  if (sp.length > 0 && !isBoundaryAfter(str, endIdx)) {
    return { unit: '', end: pos };
  }
  if (sp.length === 0 && u.length === 1 && isHangul(u) && !isBoundaryAfter(str, endIdx)) {
    return { unit: '', end: pos };
  }
  return { unit: u, end: endIdx };
}

function parseKoreanScaleNumber(str, pos) {
  const start = pos;
  let cur = pos;
  let total = 0;
  let matchedScale = false;
  let lastScale = Infinity;
  let ok = false;

  while (cur < str.length) {
    const slice = str.slice(cur);
    const m = slice.match(/^(\s*)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([억만천백])/);
    if (!m) break;
    if (cur > start && m[1].length === 0 && !matchedScale) break;
    const sc = m[4];
    const scVal = SCALE_VAL[sc];
    if (scVal >= lastScale && !(lastScale === 1e8 && scVal < 1e8)) {
      if (!(lastScale === 1e3 && scVal === 1e4)) break;
    }
    const rawNum = Number(m[2].replace(/,/g, '') + (m[3] ? '.' + m[3] : ''));
    const nextPos = cur + m[0].length;
    const nextCh = str[nextPos] || '';
    if (isHangul(nextCh) && !/[억만천백]/.test(nextCh)) {
      const uTest = parseUnitAfter(str, nextPos, false);
      if (!uTest.unit && !PARTICLE_RE.test(str.slice(nextPos))) {
        break;
      }
    }
    if (sc === '천' && str[nextPos] === '만') {
      const afterMan = nextPos + 1;
      const uTest = parseUnitAfter(str, afterMan, false);
      if (!isHangul(str[afterMan] || '') || uTest.unit || PARTICLE_RE.test(str.slice(afterMan))) {
        total += rawNum * 1e3 * 1e4;
        cur = afterMan;
        lastScale = 1e4;
        matchedScale = true;
        ok = true;
        continue;
      }
    }
    total += rawNum * scVal;
    cur = nextPos;
    lastScale = scVal;
    matchedScale = true;
    ok = true;
  }

  if (!ok) return null;

  const tail = str.slice(cur).match(/^(\s+)(\d{1,3}(?:,\d{3})+|\d+)(?![.\d])/);
  if (tail && Number(tail[2].replace(/,/g, '')) < lastScale) {
    total += Number(tail[2].replace(/,/g, ''));
    cur += tail[0].length;
  }

  const u = parseUnitAfter(str, cur, true);
  return {
    kind: 'num',
    text: str.slice(start, u.end).trim(),
    value: roundClean(total),
    unit: u.unit,
    sign: null,
    start,
    end: u.end,
  };
}

function extractTokens(rawText, { isSource = false, isDateCol = false } = {}) {
  const str = stripMaskTokens(toHalfWidth(rawText));
  const tokens = [];
  let i = 0;

  const prevDateToken = () => {
    for (let k = tokens.length - 1; k >= 0; k--) {
      if (tokens[k].kind === 'date') return tokens[k];
      if (tokens[k].kind !== 'time') break;
    }
    return null;
  };

  const prevMonthLikeToken = () => {
    for (let k = tokens.length - 1; k >= 0; k--) {
      if (tokens[k].kind === 'ym' || tokens[k].kind === 'month') return tokens[k];
      break;
    }
    return null;
  };

  while (i < str.length) {
    const rest = str.slice(i);
    let m;

    // 0a. Skip per-unit qualifiers like '1인당', '1회당', '1개당' (the '1' is a qualifier, not a quantity)
    if (isBoundaryBefore(str, i) && (m = rest.match(/^1\s*(?:인|명|회|건|개|대|가구|세대|팀|반|일|주|월|년|시간)\s*당(?=$|[\s.,;:!?()[\]~·/]|의|으로|은|는|이|가|에|을|를|평균)/))) {
      i += m[0].length;
      continue;
    }

    // 0b. Skip page/chapter numbers (제1장, 1장 ..., 2쪽, 1/2쪽, p.3, 2페이지)
    if (isBoundaryBefore(str, i)) {
      if ((m = rest.match(/^제\s*\d+\s*(?:장|절|편|조|항|쪽)(?=$|[\s.,;:!?()[\]~·/]|의|은|는|이|가|에|을|를|으로)/))) {
        i += m[0].length;
        continue;
      }
      if ((m = rest.match(/^p\.?\s*\d+(?:\s*[-~]\s*\d+)?(?=$|[\s.,;:!?()[\]~·/])/i))) {
        i += m[0].length;
        continue;
      }
      if ((m = rest.match(/^\d+\s*\/\s*\d+\s*(?:쪽|페이지)(?=$|[\s.,;:!?()[\]~·/]|의|은|는|이|가|에|을|를|으로)/))) {
        i += m[0].length;
        continue;
      }
      if ((m = rest.match(/^\d+\s*(?:쪽|페이지)(?=$|[\s.,;:!?()[\]~·/]|의|은|는|이|가|에|을|를|으로|부터|까지)/))) {
        i += m[0].length;
        continue;
      }
      if (/^\s*(?:[□ㅇ\-•·]?\s*)$/.test(str.slice(0, i)) && (m = rest.match(/^\d+\s*장(?=\s)/))) {
        i += m[0].length;
        continue;
      }
    }

    // 1. Phone numbers (e.g. 010-1234-5678, 02-123-4567)
    if (isBoundaryBefore(str, i) && (m = rest.match(/^(0\d{1,2}-\d{3,4}-\d{4})(?!\d)/))) {
      tokens.push({
        kind: 'phone',
        text: m[1],
        value: m[1].replace(/\D/g, ''),
        unit: '전화',
        start: i,
        end: i + m[1].length,
      });
      i += m[1].length;
      continue;
    }

    // 2. Full date with 4-digit year
    if (isBoundaryBefore(str, i) && (
      (m = rest.match(/^(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?(?:\s*\(([일월화수목금토])\)|\s+([일월화수목금토])요일)?/)) ||
      (m = rest.match(/^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일(?:\s*\(([일월화수목금토])\)|\s+([일월화수목금토])요일)?/)) ||
      (m = rest.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)(?:\s*\(([일월화수목금토])\)|\s+([일월화수목금토])요일)?/))
    )) {
      const y = +m[1], mo = +m[2], d = +m[3];
      if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        const dow = m[4] || m[5] || null;
        tokens.push({
          kind: 'date',
          text: m[0].trim(),
          year: y,
          month: mo,
          day: d,
          dow,
          explicitYear: true,
          start: i,
          end: i + m[0].length,
        });
        i += m[0].length;
        continue;
      }
    }

    // 3. Month + Day (no year)
    if (isBoundaryBefore(str, i) && (
      (m = rest.match(/^(\d{1,2})월\s*(\d{1,2})일(?:\s*\(([일월화수목금토])\)|\s+([일월화수목금토])요일)?/)) ||
      (m = rest.match(/^(\d{1,2})\.\s*(\d{1,2})\.(?!\d)(?:\s*\(([일월화수목금토])\)|\s+([일월화수목금토])요일)?/)) ||
      (m = rest.match(/^(\d{1,2})\.\s+(\d{1,2})(?:\s*\(([일월화수목금토])\)|\s+([일월화수목금토])요일)/)) ||
      (isDateCol && (m = rest.match(/^(\d{1,2})\.\s*(\d{1,2})(?!\d)(?:\s*\(([일월화수목금토])\)|\s+([일월화수목금토])요일)?/)))
    )) {
      const mo = +m[1], d = +m[2];
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        const dow = m[3] || m[4] || null;
        let inheritedYear = null;
        const prev = prevDateToken();
        if (prev && prev.year) {
          const between = str.slice(prev.end, i);
          if (/^\s*(?:부터|에서)?\s*(?:~|-|–|—|부터)\s*$/.test(between)) {
            inheritedYear = mo < prev.month ? prev.year + 1 : prev.year;
          }
        }
        tokens.push({
          kind: 'date',
          text: m[0].trim(),
          year: inheritedYear,
          month: mo,
          day: d,
          dow,
          explicitYear: false,
          start: i,
          end: i + m[0].length,
        });
        i += m[0].length;
        continue;
      }
    }

    // 3b. Range continuation day-only (e.g. '11월 3일부터 24일까지', '11. 3. ~ 24.')
    if (isBoundaryBefore(str, i)) {
      const prev = prevDateToken();
      if (prev) {
        const between = str.slice(prev.end, i);
        if (/^\s*(?:부터|에서)?\s*(?:~|-|–|—|부터)\s*$/.test(between)) {
          if (
            (m = rest.match(/^(\d{1,2})일(?:\s*\(([일월화수목금토])\)|\s+([일월화수목금토])요일)?/)) ||
            (m = rest.match(/^(\d{1,2})\.(?!\d)(?:\s*\(([일월화수목금토])\)|\s+([일월화수목금토])요일)?/))
          ) {
            const d = +m[1];
            if (d >= 1 && d <= 31) {
              const dow = m[2] || m[3] || null;
              tokens.push({
                kind: 'date',
                text: m[0].trim(),
                year: prev.year,
                month: prev.month,
                day: d,
                dow,
                explicitYear: false,
                start: i,
                end: i + m[0].length,
              });
              i += m[0].length;
              continue;
            }
          }
        }
      }
    }

    // 4. Year + Month (no day)
    if (isBoundaryBefore(str, i) && (
      (m = rest.match(/^(\d{4})년\s*(\d{1,2})월(?!\s*\d{1,2}일)/)) ||
      (m = rest.match(/^(\d{4})\.\s*(\d{1,2})\.(?!\s*\d)/))
    )) {
      const y = +m[1], mo = +m[2];
      if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12) {
        tokens.push({
          kind: 'ym',
          text: m[0].trim(),
          year: y,
          month: mo,
          start: i,
          end: i + m[0].length,
        });
        i += m[0].length;
        continue;
      }
    }

    // 4b. Range continuation month-only (e.g. '2026. 9. ~ 11.', '9. ~ 11.')
    if (isBoundaryBefore(str, i)) {
      const prevM = prevMonthLikeToken();
      if (prevM) {
        const between = str.slice(prevM.end, i);
        if (/^\s*(?:부터|에서)?\s*(?:~|-|–|—|부터)\s*$/.test(between)) {
          if ((m = rest.match(/^(\d{1,2})\.(?!\d)/))) {
            const mo = +m[1];
            if (mo >= 1 && mo <= 12) {
              const inheritedYear = prevM.year
                ? (mo < prevM.month ? prevM.year + 1 : prevM.year)
                : null;
              tokens.push({
                kind: 'month',
                text: m[0].trim(),
                year: inheritedYear,
                month: mo,
                start: i,
                end: i + m[0].length,
              });
              i += m[0].length;
              continue;
            }
          }
        }
      }
    }

    // 5. Standalone Year (YYYY년, YYYY학년도)
    if (isBoundaryBefore(str, i) && (m = rest.match(/^(\d{4})(?:년|학년도)/))) {
      const y = +m[1];
      if (y >= 1900 && y <= 2100) {
        tokens.push({
          kind: 'year',
          text: m[0].trim(),
          year: y,
          start: i,
          end: i + m[0].length,
        });
        i += m[0].length;
        continue;
      }
    }

    // 6. Standalone Month (M월)
    if (isBoundaryBefore(str, i) && (m = rest.match(/^(\d{1,2})월(?!\s*\d{1,2}일)/))) {
      const mo = +m[1];
      if (mo >= 1 && mo <= 12) {
        let inheritedYear = null;
        const prevM = prevMonthLikeToken();
        if (prevM && prevM.year) {
          const between = str.slice(prevM.end, i);
          if (/^\s*(?:부터|에서)?\s*(?:~|-|–|—|부터)\s*$/.test(between)) {
            inheritedYear = mo < prevM.month ? prevM.year + 1 : prevM.year;
          }
        }
        tokens.push({
          kind: 'month',
          text: m[0].trim(),
          year: inheritedYear,
          month: mo,
          start: i,
          end: i + m[0].length,
        });
        i += m[0].length;
        continue;
      }
    }

    // 6b. Dotted month range start without year (e.g. '9. ~ 11.(3개월)')
    if (isBoundaryBefore(str, i) && (m = rest.match(/^(\d{1,2})\.(?=\s*(?:~|-|–|—)\s*\d{1,2}\.(?!\d))/))) {
      const mo = +m[1];
      if (mo >= 1 && mo <= 12) {
        tokens.push({
          kind: 'month',
          text: m[0].trim(),
          year: null,
          month: mo,
          start: i,
          end: i + m[0].length,
        });
        i += m[0].length;
        continue;
      }
    }

    // 7. Time (오전/오후 H시 M분, HH:MM, H시 M분)
    if (isBoundaryBefore(str, i)) {
      if ((m = rest.match(/^(오전|오후|아침|낮|저녁|밤)\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?(?!간)/)) ||
          (m = rest.match(/^(오전|오후)\s*(\d{1,2}):(\d{2})(?!\d)/))) {
        let h = +m[2];
        const min = m[3] ? +m[3] : 0;
        const mer = m[1];
        if (h >= 0 && h <= 24 && min >= 0 && min <= 59) {
          if ((mer === '오후' || mer === '저녁' || mer === '밤') && h < 12) h += 12;
          if (mer === '오전' && h === 12) h = 0;
          tokens.push({
            kind: 'time',
            text: m[0].trim(),
            minutes: h * 60 + min,
            meridiem: mer,
            ambiguousAmPm: false,
            start: i,
            end: i + m[0].length,
          });
          i += m[0].length;
          continue;
        }
      }
      if ((m = rest.match(/^(\d{1,2}):(\d{2})(?!:\d|\d)/))) {
        const h = +m[1], min = +m[2];
        if (h >= 0 && h <= 24 && min >= 0 && min <= 59) {
          tokens.push({
            kind: 'time',
            text: m[0].trim(),
            minutes: h * 60 + min,
            meridiem: null,
            ambiguousAmPm: false,
            start: i,
            end: i + m[0].length,
          });
          i += m[0].length;
          continue;
        }
      }
      if ((m = rest.match(/^(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?(?!간)/))) {
        let h = +m[1];
        const min = m[2] ? +m[2] : 0;
        if (h >= 0 && h <= 24 && min >= 0 && min <= 59) {
          let inheritedPm = false;
          const prev = tokens[tokens.length - 1];
          if (prev && prev.kind === 'time' && prev.meridiem) {
            const between = str.slice(prev.end, i);
            if (/^\s*(?:부터|에서)?\s*(?:~|-|–|—|부터)\s*$/.test(between)) {
              if ((prev.meridiem === '오후' || prev.meridiem === '저녁' || prev.meridiem === '밤') && h < 12) {
                h += 12;
                inheritedPm = true;
              }
            }
          }
          tokens.push({
            kind: 'time',
            text: m[0].trim(),
            minutes: h * 60 + min,
            meridiem: inheritedPm ? '오후' : null,
            ambiguousAmPm: !inheritedPm && h >= 1 && h <= 12,
            start: i,
            end: i + m[0].length,
          });
          i += m[0].length;
          continue;
        }
      }
    }

    // 8. Korean scale numbers (120만 원, 1억 2천만 원, 5천원)
    if (isBoundaryBefore(str, i) && /^\d/.test(rest)) {
      const scTok = parseKoreanScaleNumber(str, i);
      if (scTok) {
        tokens.push(scTok);
        i = scTok.end;
        continue;
      }
    }

    // 9. Standard Arabic numbers (with optional leading +/- sign like +7, -3)
    if (isBoundaryBefore(str, i) && (m = rest.match(/^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?/))) {
      let sign = null;
      let start = i;
      if (i > 0 && (str[i - 1] === '+' || str[i - 1] === '-')) {
        const beforeSign = i >= 2 ? str[i - 2] : '';
        if (i === 1 || /[\s([,:;|]/.test(beforeSign)) {
          sign = str[i - 1];
          start = i - 1;
        }
      }
      const rawVal = Number(m[1].replace(/,/g, '') + (m[2] ? '.' + m[2] : ''));
      const numEnd = i + m[0].length;
      const u = parseUnitAfter(str, numEnd, true);
      let unit = u.unit;
      let val = rawVal;
      const end = u.end;
      if (unit === '억원') { val = roundClean(val * 1e8); unit = '원'; }
      else if (unit === '만원') { val = roundClean(val * 1e4); unit = '원'; }
      else if (unit === '천원') { val = roundClean(val * 1e3); unit = '원'; }
      else if (unit === '백원') { val = roundClean(val * 1e2); unit = '원'; }
      if (sign === '-') val = roundClean(-val);

      const prev = tokens[tokens.length - 1];
      if (unit && prev && prev.kind === 'num' && !prev.unit && !sign) {
        const between = str.slice(prev.end, i);
        if (/^\s*(?:~|-|–|—)\s*$/.test(between)) {
          prev.unit = unit;
        }
      }

      tokens.push({
        kind: 'num',
        text: str.slice(start, end).trim(),
        value: val,
        unit,
        sign,
        hasDecimal: Boolean(m[2]),
        start,
        end,
      });
      i = end;
      continue;
    }

    // 10. Native Korean numerals (하나~열 + determiners + counter)
    if (isBoundaryBefore(str, i) && isHangul(str[i])) {
      const detRe = new RegExp(`^(다섯|여섯|일곱|여덟|아홉|하나|둘|셋|넷|한|두|세|석|네|넉|열)(\\s*)(${NATIVE_COUNTER_RE})`);
      if ((m = rest.match(detRe))) {
        const word = m[1];
        const sp = m[2];
        const counter = m[3];
        const end = i + m[0].length;
        const glued = sp.length === 0 ? word + counter : '';
        const needsSpace = sp.length === 0 && word.length === 1 && NATIVE_SPACE_REQUIRED_COUNTERS.has(counter);
        const isBlocked = (glued && NATIVE_NO_SPACE_BLOCK.has(glued)) || needsSpace;
        const isIdiom = (word === '한' && counter === '번' && /^\s*(?:더|쯤|씩|만|해|보)/.test(str.slice(end))) ||
          (word === '한' && sp.length === 0 && counter === '번');
        if (!isBlocked && !isIdiom && isBoundaryAfter(str, end)) {
          const val = NATIVE_DET[word] ?? NATIVE_NOUN[word];
          if (val !== undefined) {
            tokens.push({
              kind: 'num',
              text: m[0].trim(),
              value: val,
              unit: counter,
              sign: null,
              hasDecimal: false,
              start: i,
              end,
            });
            i = end;
            continue;
          }
        }
      }
    }

    i += 1;
  }

  return tokens;
}

function parseHeaderUnit(cellText) {
  const s = toHalfWidth(cellText || '');
  const m = s.match(/\(\s*([가-힣A-Za-z%㎡²℃\s]+?)\s*\)/);
  if (!m) return { unit: '', scale: 1 };
  const inside = m[1].replace(/\s+/g, '');
  if (inside === '억원') return { unit: '원', scale: 1e8, rawUnit: '억원' };
  if (inside === '만원') return { unit: '원', scale: 1e4, rawUnit: '만원' };
  if (inside === '천원') return { unit: '원', scale: 1e3, rawUnit: '천원' };
  if (inside === '백원') return { unit: '원', scale: 1e2, rawUnit: '백원' };
  const u = parseUnitAfter(inside, 0, false);
  if (u.unit && u.end === inside.length) return { unit: u.unit, scale: 1, rawUnit: u.unit };
  return { unit: '', scale: 1 };
}

function splitTableCells(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim());
}

function getTokenWindow(checkText, tok, lineTokens) {
  let prevEnd = 0;
  let nextStart = checkText.length;
  for (const t of lineTokens) {
    if (t === tok) continue;
    if (t.end <= tok.start && t.end > prevEnd) prevEnd = t.end;
    if (t.start >= tok.end && t.start < nextStart) nextStart = t.start;
  }
  const beforeFull = checkText.slice(prevEnd, tok.start);
  const afterFull = checkText.slice(tok.end, nextStart);

  // Trim beforeSeg to the nearest clause delimiter (comma, semicolon, parens)
  const bCut = Math.max(
    beforeFull.lastIndexOf(','),
    beforeFull.lastIndexOf(';'),
    beforeFull.lastIndexOf('('),
    beforeFull.lastIndexOf(')')
  );
  const beforeSeg = bCut >= 0 ? beforeFull.slice(bCut + 1) : beforeFull;

  // Trim afterSeg to nearest clause delimiter
  const aMatch = afterFull.match(/^[^,;()\n]*/);
  const afterSeg = aMatch ? aMatch[0] : afterFull;

  // Full clause containing tok (between commas/semicolons)
  const cLeft = Math.max(checkText.lastIndexOf(',', tok.start), checkText.lastIndexOf(';', tok.start));
  const cRightComma = checkText.indexOf(',', tok.end);
  const cRightSemi = checkText.indexOf(';', tok.end);
  const cRights = [cRightComma, cRightSemi].filter(x => x >= 0);
  const cRight = cRights.length ? Math.min(...cRights) : checkText.length;
  const fullClause = checkText.slice(cLeft >= 0 ? cLeft + 1 : 0, cRight);

  return { beforeSeg, afterSeg, beforeFull, afterFull, fullClause };
}

function detectClaims(checkText, tok, lineTokens, { hdr = null, row = null, unit = '' } = {}) {
  const { beforeSeg, afterSeg, fullClause } = getTokenWindow(checkText, tok, lineTokens);
  const cu = canonUnit(unit || tok.unit || '');

  const sumStrict = /(?:^|[\s:(·\[])(?:누적|합계|총합|총계|총액|합산|도합)/.test(beforeSeg) || Boolean(row && row.isTotal);
  const sumLoose = /(?:^|[\s:(·\[])(?:총(?=\s|액|계|합|원|명|건|회|분|시간|일|개월|개|$)|모두(?=\s|$))/.test(beforeSeg);
  const sum = sumStrict || sumLoose;

  const avg = /평균/.test(beforeSeg) || Boolean(row && row.isAvg);

  let perUnit = null;
  const perM = beforeSeg.match(/(?:([가-힣]{2,6})\s+)?(?:1?\s*(인|명|회|건|개|대|가구|세대|팀|반|일|월|년|시간)\s*당|(월|일|회|연|인)평균)/);
  if (perM) {
    const rawDiv = perM[2] || perM[3];
    let divUnit = canonUnit(rawDiv);
    if (rawDiv === '월') divUnit = '개월';
    if (rawDiv === '연') divUnit = '년';
    perUnit = { divisorUnit: divUnit, qualifier: perM[1] || '' };
  }

  const maxRe = /(?:최다|최대|최고|가장\s*(?:많|큰|크|높|긴|길))/;
  const minRe = /(?:최소|최저|가장\s*(?:적|작|낮|짧))/;
  const max = maxRe.test(beforeSeg) || maxRe.test(afterSeg);
  const min = minRe.test(beforeSeg) || minRe.test(afterSeg);

  // Target-value expressions like '4대로 늘림' or '19건으로 증가' are NOT deltas
  const isTargetChange = /^(?:으)?로\s*(?:늘|줄|증가|감소|확대|축소)/.test(afterSeg);
  const afterNoExtrema = afterSeg.replace(/가장\s*(?:많|적|큰|크|작|높|낮|긴|길|짧)\S*/g, '');
  let diff = false;
  let diffDir = 'any';

  if ((hdr && hdr.isDiffCol) || tok.sign) {
    diff = true;
    diffDir = tok.sign === '+' ? 'inc' : tok.sign === '-' ? 'dec' : 'any';
  } else if (!isTargetChange) {
    const afterDiffRe = /(?:늘어|늘었|늘음|줄어|줄었|줄음|증가|감소|차이|더\s*(?:많|적|크|작|높|낮|길|짧)|초과|미달|늘림|줄임)/;
    const beforeDiffRe = /(?:보다|대비|차이|증감|증가|감소|늘어난|줄어든)/;
    const afterCmpRe = /(?:많|적|크|작|높|낮|길|짧|늘|줄|증가|감소|차이)/;
    if (afterDiffRe.test(afterNoExtrema)) {
      diff = true;
    } else if (beforeDiffRe.test(beforeSeg) && (afterCmpRe.test(afterNoExtrema) || /(?:차이|증감|늘어난|줄어든)/.test(beforeSeg) || (/대비/.test(beforeSeg) && !/^(?:으)?로/.test(afterSeg)))) {
      diff = true;
    }
    if (diff) {
      if (/늘|증가|많|크|높|길|초과/.test(afterNoExtrema) || /증가|늘어난/.test(beforeSeg)) diffDir = 'inc';
      else if (/줄|감소|적|작|낮|짧|미달/.test(afterNoExtrema) || /감소|줄어든/.test(beforeSeg)) diffDir = 'dec';
    }
  }

  const ratio = cu === '%' || (hdr && hdr.isRatioCol) || /비중|비율|점유/.test(beforeSeg) || /비중|차지|비율|점유/.test(afterSeg);
  const multiple = cu === '배';

  // Duration claim when unit is a time/date duration with period cues or adjacent range on the same line
  const hasSameLineTimeRange = hasRangePair(checkText, lineTokens, 'time');
  const hasSameLineDateRange = hasRangePair(checkText, lineTokens, 'date');
  const hasSameLineMonthRange = hasRangePair(checkText, lineTokens, 'month');
  const duration = ['일', '개월', '시간', '분'].includes(cu) && (
    /기간|동안/.test(fullClause) ||
    /(?:일간|개월간|달간)$/.test(tok.unit || '') ||
    (cu === '시간' && hasSameLineTimeRange) ||
    (cu === '분' && hasSameLineTimeRange) ||
    (cu === '일' && hasSameLineDateRange) ||
    (cu === '개월' && hasSameLineMonthRange)
  );

  const hasAny = sum || avg || Boolean(perUnit) || max || min || diff || ratio || multiple || duration;
  return {
    hasAny,
    sum, sumStrict,
    avg, perUnit,
    max, min,
    diff, diffDir,
    ratio, multiple, duration,
    beforeSeg, afterSeg, fullClause,
  };
}

function hasRangePair(text, tokens, kind) {
  const isKind = t => kind === 'month' ? (t.kind === 'ym' || t.kind === 'month') : t.kind === kind;
  for (let i = 0; i < tokens.length - 1; i++) {
    if (!isKind(tokens[i])) continue;
    for (let j = i + 1; j < tokens.length; j++) {
      if (!isKind(tokens[j])) continue;
      const between = text.slice(tokens[i].end, tokens[j].start);
      if (/^\s*(?:부터|에서)?\s*(?:~|-|–|—|부터)\s*$/.test(between)) return true;
      break;
    }
  }
  return false;
}

function extractTimeSpansFromLine(text, tokens) {
  const spans = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    if (tokens[i].kind !== 'time') continue;
    for (let j = i + 1; j < tokens.length; j++) {
      if (tokens[j].kind !== 'time') continue;
      const between = text.slice(tokens[i].end, tokens[j].start);
      if (/^\s*(?:부터|에서)?\s*(?:~|-|–|—|부터)\s*$/.test(between)) {
        const startMin = tokens[i].minutes;
        let endMin = tokens[j].minutes;
        if (endMin <= startMin && tokens[j].ambiguousAmPm && endMin + 720 > startMin) {
          endMin += 720;
        }
        if (endMin > startMin) {
          const diffMin = endMin - startMin;
          spans.push({
            startMin, endMin, diffMin,
            hours: roundClean(diffMin / 60),
            how: `${fmtTime(startMin)}~${fmtTime(endMin)}`,
            line: text,
          });
        }
      }
      break;
    }
  }
  return spans;
}

function extractDateSpansFromLine(text, tokens, resolveYearFn) {
  const spans = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    if (tokens[i].kind !== 'date') continue;
    for (let j = i + 1; j < tokens.length; j++) {
      if (tokens[j].kind !== 'date') continue;
      const between = text.slice(tokens[i].end, tokens[j].start);
      if (/^\s*(?:부터|에서)?\s*(?:~|-|–|—|부터)\s*$/.test(between)) {
        const d1 = tokens[i], d2 = tokens[j];
        const y1 = d1.year || resolveYearFn(d1.month, d1.day);
        const y2 = d2.year || (d2.month < d1.month ? y1 + 1 : y1);
        if (validDate(y1, d1.month, d1.day) && validDate(y2, d2.month, d2.day)) {
          const dt1 = new Date(y1, d1.month - 1, d1.day);
          const dt2 = new Date(y2, d2.month - 1, d2.day);
          if (dt2 >= dt1) {
            const days = Math.round((dt2 - dt1) / 86400000) + 1;
            spans.push({
              days,
              how: `${d1.month}. ${d1.day}. ~ ${d2.month}. ${d2.day}.`,
              line: text,
            });
          }
        }
      }
      break;
    }
  }
  return spans;
}

function extractMonthSpansFromLine(text, tokens) {
  const spans = [];
  const isM = t => t.kind === 'ym' || t.kind === 'month';
  for (let i = 0; i < tokens.length - 1; i++) {
    if (!isM(tokens[i])) continue;
    for (let j = i + 1; j < tokens.length; j++) {
      if (!isM(tokens[j])) continue;
      const between = text.slice(tokens[i].end, tokens[j].start);
      if (/^\s*(?:부터|에서)?\s*(?:~|-|–|—|부터)\s*$/.test(between)) {
        const m1 = tokens[i], m2 = tokens[j];
        let months;
        if (m1.year && m2.year) {
          months = (m2.year - m1.year) * 12 + (m2.month - m1.month) + 1;
        } else if (m2.month >= m1.month) {
          months = m2.month - m1.month + 1;
        } else {
          months = (12 - m1.month + 1) + m2.month;
        }
        if (months >= 1 && months <= 120) {
          spans.push({
            months,
            how: `${m1.month}월 ~ ${m2.month}월`,
            line: text,
          });
        }
      }
      break;
    }
  }
  return spans;
}

function extractProductsFromText(text, tokens, ev) {
  // Finds expressions like '300,000원×2명' or '3,000원 * 80명' (2+ factors)
  const products = [];
  let i = 0;
  while (i < tokens.length) {
    if (tokens[i].kind !== 'num') { i++; continue; }
    const chain = [tokens[i]];
    let j = i;
    while (j + 1 < tokens.length && tokens[j + 1].kind === 'num') {
      const between = text.slice(tokens[j].end, tokens[j + 1].start);
      if (/^\s*[×*xX]\s*$/.test(between)) {
        chain.push(tokens[j + 1]);
        j++;
      } else {
        break;
      }
    }
    if (chain.length >= 2) {
      const product = roundClean(chain.reduce((acc, t) => acc * t.value, 1));
      const allFactorsInMemo = chain.every(t => isNumInMemo(ev, t.value, t.unit));
      const how = chain.map(t => fmtNum(t.value)).join(' × ');
      products.push({
        product,
        factors: chain,
        allFactorsInMemo,
        how,
        start: chain[0].start,
        end: chain[chain.length - 1].end,
      });
      i = j + 1;
    } else {
      i++;
    }
  }
  return products;
}

function extractMemoLabeledItems(line, toks) {
  const items = [];
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.kind !== 'num') continue;
    const prevEnd = k > 0 ? toks[k - 1].end : 0;
    const rawBefore = line.slice(prevEnd, t.start);
    const seg = rawBefore.split(/[,.;:()\n]/).pop().trim();
    const label = seg.replace(/^(?:및|와|과|은|는|이|가|을|를|에|에서)\s+/, '').trim();
    if (label.length >= 2) {
      items.push({ label, value: t.value, unit: t.unit, canonUnit: canonUnit(t.unit), line });
    }
    // Also attach preceding month or ordinal token as label (e.g. '9월 12건', '1회 송편 14명')
    if (k > 0) {
      const prev = toks[k - 1];
      if (prev.kind === 'month') {
        const between = line.slice(prev.end, t.start);
        if (!/[.,;:]/.test(between)) {
          items.push({ label: `${prev.month}월`, value: t.value, unit: t.unit, canonUnit: canonUnit(t.unit), line });
        }
      } else if (prev.kind === 'num' && ORDINAL_UNITS.has(canonUnit(prev.unit))) {
        const between = line.slice(prev.end, t.start);
        if (!/[.,;:]/.test(between)) {
          items.push({ label: `${prev.value}회`, value: t.value, unit: t.unit, canonUnit: canonUnit(t.unit), line });
        }
      }
    }
  }
  return items;
}

function extractMemoGroupsFromLine(line, toks) {
  // Split line into sentences (by '. ' or end) so separate sentences like '2대뿐... 다음엔 4대로.' aren't summed
  const groups = [];
  const sentences = line.split(/(?<=[.!?])\s+/);
  let offset = 0;
  for (const sent of sentences) {
    const start = line.indexOf(sent, offset);
    const end = start + sent.length;
    offset = end;
    const sToks = toks.filter(t => t.kind === 'num' && t.start >= start && t.end <= end);
    const byUnit = new Map();
    for (const t of sToks) {
      const cu = canonUnit(t.unit);
      if (!cu || ORDINAL_UNITS.has(cu)) continue;
      // Exclude multiplication factor pairs like '30만원씩 2명' or '3천원 80명' (different units adjacent)
      const before = line.slice(Math.max(start, t.start - 10), t.start);
      if (/[×*]\s*$/.test(before)) continue;
      // 「10명 중 8명」은 전체와 부분이라 더하거나 평균 낼 묶음이 아니다
      if (/중(?:에서?)?\s*$/.test(before) || /^\s*중(?=[\s에])/.test(line.slice(t.end))) continue;
      if (!byUnit.has(cu)) byUnit.set(cu, []);
      byUnit.get(cu).push({ value: t.value, unit: t.unit, canonUnit: cu });
    }
    for (const [cu, vals] of byUnit) {
      if (vals.length >= 2) {
        const sum = roundClean(vals.reduce((a, b) => a + b.value, 0));
        const avg = round1(sum / vals.length);
        const min = Math.min(...vals.map(v => v.value));
        const max = Math.max(...vals.map(v => v.value));
        const sumHow = vals.map(v => fmtNum(v.value)).join(' + ');
        groups.push({
          unit: cu,
          vals,
          sum,
          avg,
          min,
          max,
          sumHow,
          avgHow: `(${sumHow}) ÷ ${vals.length}`,
          extremaHow: vals.map(v => fmtNum(v.value)).join(', '),
        });
      }
    }
  }
  return groups;
}

function buildSourceEvidence(sources, today) {
  const list = (Array.isArray(sources) ? sources : [sources]).filter(Boolean).map(s => String(s));
  const todayYear = today.getFullYear();
  const todayMonth = today.getMonth() + 1;
  const todayDay = today.getDate();

  const joined = list.map(toHalfWidth).join('\n');
  const hasNextYearCue = /내년|익년|이듬해|차년도|다음\s*해/.test(joined);

  const allowedYears = new Set([todayYear]);
  if (hasNextYearCue) allowedYears.add(todayYear + 1);

  const memoNumbers = [];
  const memoClaims = [];
  const memoGroups = [];
  const memoLabeledItems = [];
  const memoOrdinalMax = new Map();
  const memoDates = new Set([`${todayMonth}-${todayDay}`]);
  const memoDateDows = new Map();
  const memoMonths = new Set([todayMonth]);
  const memoMonthYears = new Map();
  const memoTimes = [];
  const memoPhones = new Set();
  const memoWeeklyDates = new Map();
  const memoTimeSpans = [];
  const memoDateSpans = [];
  const memoMonthSpans = [];

  for (const src of list) {
    const lines = src.split('\n');
    for (const rawLine of lines) {
      const line = toHalfWidth(rawLine);
      const lineHasNextYear = /내년|익년|이듬해|차년도|다음\s*해/.test(line);
      const toks = extractTokens(line, { isSource: true });

      const weeklyMatch = line.match(/매주(?:\s*([일월화수목금토])요일?)?/);
      const lineDates = toks.filter(t => t.kind === 'date');
      const lineMonths = [];

      for (const t of toks) {
        if (t.kind === 'phone') {
          memoPhones.add(t.value);
        } else if (t.kind === 'year') {
          allowedYears.add(t.year);
        } else if (t.kind === 'ym') {
          allowedYears.add(t.year);
          memoMonths.add(t.month);
          memoMonthYears.set(t.month, t.year);
          lineMonths.push(t.month);
        } else if (t.kind === 'month') {
          memoMonths.add(t.month);
          lineMonths.push(t.month);
          if (lineHasNextYear && !memoMonthYears.has(t.month)) {
            memoMonthYears.set(t.month, todayYear + 1);
          }
        } else if (t.kind === 'date') {
          if (t.year) {
            allowedYears.add(t.year);
            memoMonthYears.set(t.month, t.year);
          } else if (lineHasNextYear && !memoMonthYears.has(t.month)) {
            memoMonthYears.set(t.month, todayYear + 1);
          }
          const md = `${t.month}-${t.day}`;
          memoDates.add(md);
          memoMonths.add(t.month);
          if (t.dow) {
            if (!memoDateDows.has(md)) memoDateDows.set(md, new Set());
            memoDateDows.get(md).add(t.dow);
          }
        } else if (t.kind === 'time') {
          memoTimes.push({ minutes: t.minutes, ambiguousAmPm: t.ambiguousAmPm });
        } else if (t.kind === 'num') {
          const cu = canonUnit(t.unit);
          memoNumbers.push({ value: t.value, unit: t.unit, canonUnit: cu, line });
          if (ORDINAL_UNITS.has(cu) && Number.isInteger(t.value) && t.value >= 1) {
            memoOrdinalMax.set(cu, Math.max(memoOrdinalMax.get(cu) || 0, t.value));
          }
          const cl = detectClaims(line, t, toks, { unit: t.unit });
          if (cl.hasAny) {
            memoClaims.push({
              claims: cl,
              value: t.value,
              unit: t.unit,
              canonUnit: cu,
              line,
              clause: cl.fullClause,
            });
          }
        }
      }

      // Spans from this memo line
      for (const ts of extractTimeSpansFromLine(line, toks)) memoTimeSpans.push(ts);
      const resolveMemoYear = (mo) => memoMonthYears.get(mo) || (lineHasNextYear ? todayYear + 1 : todayYear);
      for (const ds of extractDateSpansFromLine(line, toks, resolveMemoYear)) memoDateSpans.push(ds);
      for (const ms of extractMonthSpansFromLine(line, toks)) memoMonthSpans.push(ms);

      // Consecutive months enumerated on a memo line (e.g. '9월 12건, 10월 19건, 11월 25건')
      if (lineMonths.length >= 2) {
        const uniq = [...new Set(lineMonths)];
        // Check contiguous ascending run(s)
        let runStart = 0;
        for (let k = 1; k <= uniq.length; k++) {
          const contiguous = k < uniq.length && (uniq[k] === uniq[k - 1] + 1 || (uniq[k - 1] === 12 && uniq[k] === 1));
          if (!contiguous) {
            const len = k - runStart;
            if (len >= 2) {
              memoMonthSpans.push({
                months: len,
                how: `${uniq[runStart]}월 ~ ${uniq[k - 1]}월`,
                line,
              });
            }
            runStart = k;
          }
        }
      }

      // Comparable groups and labeled items
      for (const g of extractMemoGroupsFromLine(line, toks)) memoGroups.push(g);
      for (const li of extractMemoLabeledItems(line, toks)) memoLabeledItems.push(li);

      // Weekly schedule detection
      if (weeklyMatch && lineDates.length >= 2) {
        const targetDow = weeklyMatch[1] || null;
        const d1 = lineDates[0];
        const d2 = lineDates[1];
        let y = d1.year || (lineHasNextYear ? todayYear + 1 : todayYear);
        if (!d1.year && targetDow) {
          const candYears = lineHasNextYear ? [todayYear + 1, todayYear] : [todayYear, ...(hasNextYearCue ? [todayYear + 1] : [])];
          for (const cy of candYears) {
            if (validDate(cy, d1.month, d1.day) && getDow(cy, d1.month, d1.day) === targetDow) {
              y = cy;
              break;
            }
          }
        }
        const y2 = d2.year || (d2.month < d1.month ? y + 1 : y);
        if (validDate(y, d1.month, d1.day) && validDate(y2, d2.month, d2.day)) {
          const startDt = new Date(y, d1.month - 1, d1.day);
          const endDt = new Date(y2, d2.month - 1, d2.day);
          if (targetDow) {
            for (const d of [d1, d2]) {
              const md = `${d.month}-${d.day}`;
              if (!memoDateDows.has(md)) memoDateDows.set(md, new Set());
              memoDateDows.get(md).add(targetDow);
            }
          }
          if (endDt >= startDt && (endDt - startDt) <= 370 * 86400000) {
            const cur = new Date(startDt.getTime());
            if (targetDow && DOW[cur.getDay()] !== targetDow) {
              while (cur <= endDt && DOW[cur.getDay()] !== targetDow) cur.setDate(cur.getDate() + 1);
            }
            const howStr = `${d1.month}. ${d1.day}.부터 매주`;
            while (cur <= endDt) {
              const cm = cur.getMonth() + 1;
              const cd = cur.getDate();
              const cy = cur.getFullYear();
              const md = `${cm}-${cd}`;
              if (!memoDates.has(md)) {
                memoWeeklyDates.set(md, { how: howStr, year: cy, dow: DOW[cur.getDay()] });
              }
              if (targetDow) {
                if (!memoDateDows.has(md)) memoDateDows.set(md, new Set());
                memoDateDows.get(md).add(DOW[cur.getDay()]);
              }
              cur.setDate(cur.getDate() + 7);
            }
          }
        }
      }
    }
  }

  return {
    todayYear, todayMonth, todayDay,
    hasNextYearCue, allowedYears,
    memoNumbers, memoClaims, memoGroups, memoLabeledItems, memoOrdinalMax,
    memoDates, memoDateDows, memoMonths, memoMonthYears,
    memoTimes, memoPhones, memoWeeklyDates,
    memoTimeSpans, memoDateSpans, memoMonthSpans,
  };
}

function isNumInMemo(ev, value, unit) {
  return ev.memoNumbers.some(m => numEq(m.value, value) && unitsCompatible(m.unit, unit));
}

function findTimeUnitConversion(ev, val, unit) {
  const cu = canonUnit(unit);
  if (cu === '분') {
    for (const m of ev.memoNumbers) {
      if (m.canonUnit === '시간' && numEq(m.value * 60, val)) {
        return `${fmtNum(m.value)}시간 × 60`;
      }
    }
  } else if (cu === '시간') {
    for (const m of ev.memoNumbers) {
      if (m.canonUnit === '분' && (numEq(roundClean(m.value / 60), val) || numEq(round1(m.value / 60), val))) {
        return `${fmtNum(m.value)}분 ÷ 60`;
      }
    }
  }
  return null;
}

function parseOutline(outline) {
  const rawLines = String(outline || '').split(/\r?\n/);
  const items = [];
  let curTable = null;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^\/\//.test(trimmed)) continue;
    if (/^@(?:쪽수|틀):/.test(trimmed)) continue;

    if (/^\[표(?:\s+\d+)?\]$/.test(trimmed)) {
      curTable = { kind: 'table', rows: [] };
      items.push(curTable);
      continue;
    }
    if (/^\[\/표\]$/.test(trimmed)) {
      curTable = null;
      continue;
    }

    if (curTable) {
      if (/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(trimmed)) continue;
      const cells = splitTableCells(trimmed);
      const isPhoto = cells.every(c => !c || /^\[사진(?:\s*\d+)?\]$/.test(c));
      curTable.rows.push({ rawLine: trimmed, cells, isPhoto });
      continue;
    }

    if (/^\[(?:빈줄|쪽나눔|원본\s*\d+)\]$/.test(trimmed)) continue;

    let checkText = trimmed;
    let displayLine = trimmed;
    const isSubheading = /^\[(?:소제목\d*|제목줄)\]/.test(trimmed);
    const swapM = trimmed.match(/^@바꾸기:\s*.*?=>\s*(.*)$/);
    if (swapM) {
      checkText = swapM[1];
      displayLine = swapM[1].trim();
    } else if (/^@제목:\s*/.test(trimmed)) {
      checkText = trimmed.replace(/^@제목:\s*/, '').replace(/\\n/g, ' ');
      displayLine = checkText.trim();
    }
    checkText = stripOutlineMarkup(checkText);
    items.push({ kind: 'line', rawLine: displayLine, checkText, isSubheading });
  }

  return items;
}

function extractRowLabels(row, valueColIdx, table) {
  const labels = [];
  for (let c = 0; c < row.cells.length; c++) {
    if (c === valueColIdx) continue;
    const hdr = table.colHeaders[c] || {};
    if (hdr.isRatioCol || hdr.isDiffCol || hdr.isDateCol) continue;
    if (c === 0 && table.skipCol0Seq) continue;
    const cleaned = stripOutlineMarkup(row.cells[c] || '').trim();
    if (!cleaned || cleaned === '-' || cleaned === '—') continue;
    // Skip pure numbers or pure multiplication formulas as labels
    if (/^[\d,.\s×*xX원명개건%+-]+$/.test(cleaned)) continue;
    labels.push(cleaned);
    // Also add concise first-word / stem if label has spaces or trailing '만들기'/'교육'
    const stripped = cleaned.replace(/\s*(?:만들기|교육|제작|실시|운영)$/, '').trim();
    if (stripped.length >= 2 && stripped !== cleaned) labels.push(stripped);
  }
  return [...new Set(labels)];
}

function labelMatchesText(label, text) {
  if (!label || !text) return false;
  const normText = toHalfWidth(text);
  const normLabel = toHalfWidth(label).trim();
  if (!normLabel) return false;

  // For short ordinal labels like '1회', match '1회' or '1회차' (not '11회' or '4회 동안')
  const ordM = normLabel.match(/^(\d+)(회|차)$/);
  if (ordM) {
    const n = ordM[1];
    const re = new RegExp(`(?<!\\d)${n}(?:회차|회|차)(?!\\s*동안)`);
    return re.test(normText);
  }
  // For month labels like '9월', avoid matching '19월'
  const monM = normLabel.match(/^(\d{1,2})월$/);
  if (monM) {
    const re = new RegExp(`(?<!\\d)${monM[1]}월`);
    return re.test(normText);
  }
  if (normText.includes(normLabel)) return true;
  // Whitespace-insensitive match for multi-word labels (e.g. '소화기 사용법' vs '소화기사용법')
  if (normLabel.includes(' ') && normText.replace(/\s+/g, '').includes(normLabel.replace(/\s+/g, ''))) {
    return true;
  }
  // For 3+ char item names ending in '비' (e.g. '강사비', '다과비'), allow stem match if full not found
  if (normLabel.length >= 3 && normLabel.endsWith('비')) {
    const stem = normLabel.slice(0, -1);
    if (stem.length >= 2 && normText.includes(stem)) return true;
  }
  return false;
}

function analyzeTables(items, ev) {
  const tableColSums = [];
  const tableColAvgs = [];
  const tableRowCounts = new Set();
  const allColStats = [];

  for (const item of items) {
    if (item.kind !== 'table') continue;
    const rows = item.rows;
    const hasPhotoRow = rows.some(r => r.isPhoto);
    if (hasPhotoRow || rows.length < 2 || rows[0].cells.length < 2) {
      item.isPhotoTable = hasPhotoRow;
      item.colHeaders = [];
      item.colStats = [];
      item.ratioCols = [];
      item.diffCols = [];
      item.dataRows = [];
      item.dataRowCount = 0;
      item.skipCol0Seq = false;
      continue;
    }

    item.isPhotoTable = false;
    rows[0].isHeader = true;
    item.colHeaders = rows[0].cells.map(c => {
      const info = parseHeaderUnit(c);
      const norm = c.replace(/\s+/g, '');
      info.isStrictOrderCol = /^(?:순서|순번|번호|연번|연번호|일련번호|no\.?|#)$/i.test(norm);
      info.isOrdinalCol = info.isStrictOrderCol || /^(?:회차|차수|차례)$/i.test(norm);
      info.isDateCol = /날짜|기한|기간|일시|일정/.test(norm);
      info.isDiffCol = /대비|증감|차이|변동/.test(norm);
      info.isRatioCol = info.unit === '%' || /비중|비율|구성비|점유율|퍼센트|%/.test(norm);
      if (info.isRatioCol && !info.unit) info.unit = '%';
      return info;
    });

    const dataRows = [];
    let totalRow = null;
    for (let r = 1; r < rows.length; r++) {
      const c0 = (rows[r].cells[0] || '').replace(/\s+/g, '');
      if (/^(?:계|합계|총계|소계|총합)$/.test(c0)) {
        rows[r].isTotal = true;
        totalRow = rows[r];
      } else if (c0 === '평균') {
        rows[r].isAvg = true;
      } else if (!rows[r].isPhoto) {
        rows[r].dataRowIdx = dataRows.length;
        dataRows.push(rows[r]);
      }
    }

    item.dataRows = dataRows;
    item.dataRowCount = dataRows.length;
    if (dataRows.length >= 2) tableRowCounts.add(dataRows.length);

    // Detect sequential 1, 2, ..., k order numbers in column 0
    let isCol0PlainSeq = dataRows.length >= 2;
    for (let idx = 0; idx < dataRows.length; idx++) {
      const c0 = stripOutlineMarkup(dataRows[idx].cells[0] || '').trim();
      if (!new RegExp(`^${idx + 1}$`).test(c0)) {
        isCol0PlainSeq = false;
        break;
      }
    }
    item.skipCol0Seq = isCol0PlainSeq;

    // Pre-extract same-row multiplication formulas for every data row
    for (const row of dataRows) {
      row.products = [];
      for (let c = 0; c < row.cells.length; c++) {
        const cleaned = stripOutlineMarkup(row.cells[c] || '');
        const toks = extractTokens(cleaned);
        const prods = extractProductsFromText(cleaned, toks, ev);
        for (const p of prods) {
          row.products.push({ ...p, formulaColIdx: c });
        }
      }
    }

    const numCols = Math.max(...rows.map(r => r.cells.length));
    item.colStats = [];
    item.ratioCols = [];
    item.diffCols = [];

    for (let c = 0; c < numCols; c++) {
      const hdr = item.colHeaders[c] || { unit: '', scale: 1 };
      if (hdr.isOrdinalCol || hdr.isDateCol || hdr.isDiffCol || hdr.isRatioCol) {
        item.colStats[c] = null;
        continue;
      }
      const vals = [];
      const valByRowIdx = new Map();
      let allSingleNum = true;
      for (const row of dataRows) {
        const cell = (row.cells[c] || '').trim();
        if (!cell || cell === '-' || cell === '—') continue;
        const cleaned = stripOutlineMarkup(cell);
        const toks = extractTokens(cleaned, { isDateCol: false });
        if (toks.length === 1 && toks[0].kind === 'num') {
          const t = toks[0];
          const unit = t.unit || hdr.unit;
          const rawVal = t.value;
          const scaledVal = (!t.unit && hdr.scale > 1) ? roundClean(rawVal * hdr.scale) : rawVal;

          let grounded = false;
          let groundKind = '';
          let groundHow = '';
          if (isNumInMemo(ev, scaledVal, unit)) {
            grounded = true;
            groundKind = 'memo';
          } else {
            const tc = findTimeUnitConversion(ev, scaledVal, unit);
            if (tc) {
              grounded = true;
              groundKind = 'timeConv';
              groundHow = tc;
            } else {
              const prod = row.products.find(p => p.formulaColIdx !== c && p.allFactorsInMemo && numEq(p.product, scaledVal));
              if (prod) {
                grounded = true;
                groundKind = 'product';
                groundHow = prod.how;
              }
            }
          }

          const labels = extractRowLabels(row, c, item);
          const entry = {
            value: scaledVal, rawVal, unit, rawUnit: hdr.rawUnit || unit,
            grounded, groundKind, groundHow,
            rowIdx: row.dataRowIdx, labels,
          };
          vals.push(entry);
          valByRowIdx.set(row.dataRowIdx, entry);
        } else {
          allSingleNum = false;
        }
      }

      if (allSingleNum && vals.length >= 2) {
        const actualSum = roundClean(vals.reduce((a, b) => a + b.value, 0));
        const rawSum = roundClean(vals.reduce((a, b) => a + b.rawVal, 0));
        const colUnit = hdr.unit || vals.find(v => v.unit)?.unit || '';
        const allGrounded = vals.every(v => v.grounded);
        const avgRounded1 = round1(actualSum / vals.length);
        const rawAvgRounded1 = round1(rawSum / vals.length);
        const sumHow = vals.map(v => fmtNum(v.rawVal)).join(' + ');
        const avgHow = `(${sumHow}) ÷ ${vals.length}`;
        const minVal = Math.min(...vals.map(v => v.value));
        const maxVal = Math.max(...vals.map(v => v.value));

        // Capture written sum in '계' row if present (for Requirement 4 cascading check)
        let writtenSum = null;
        if (totalRow && totalRow.cells[c]) {
          const tToks = extractTokens(stripOutlineMarkup(totalRow.cells[c]));
          if (tToks.length === 1 && tToks[0].kind === 'num') {
            const tv = tToks[0];
            writtenSum = (!tv.unit && hdr.scale > 1) ? roundClean(tv.value * hdr.scale) : tv.value;
          }
        }

        const stat = {
          table: item, colIdx: c,
          vals, valByRowIdx, actualSum, rawSum, writtenSum,
          unit: colUnit, canonUnit: canonUnit(colUnit), scale: hdr.scale || 1,
          allGrounded, avgRounded1, rawAvgRounded1, sumHow, avgHow,
          minVal, maxVal,
        };
        item.colStats[c] = stat;
        allColStats.push(stat);

        if (allGrounded) {
          tableColSums.push({ sum: actualSum, rawSum, unit: colUnit, how: sumHow, vals, stat });
          tableColAvgs.push({ avg: avgRounded1, rawAvg: rawAvgRounded1, unit: colUnit, how: avgHow, vals, stat });
        }
      } else {
        item.colStats[c] = null;
      }
    }

    // Link ratio and diff columns to nearest numeric value column in this table
    const findRefCol = (c, targetUnit) => {
      let best = null;
      for (let k = c - 1; k >= 0; k--) {
        const st = item.colStats[k];
        if (!st) continue;
        if (!targetUnit || targetUnit === '%' || unitsCompatible(st.unit, targetUnit)) {
          best = st;
          break;
        }
      }
      if (!best) {
        best = item.colStats.find(st => st && (!targetUnit || targetUnit === '%' || unitsCompatible(st.unit, targetUnit))) || null;
      }
      return best;
    };

    for (let c = 0; c < numCols; c++) {
      const hdr = item.colHeaders[c] || {};
      if (hdr.isRatioCol) {
        const refStat = findRefCol(c, '%');
        if (refStat) {
          const ratios = refStat.vals.map(v => ({
            ...v,
            pct: refStat.actualSum > 0 ? round1((v.value / refStat.actualSum) * 100) : 0,
            rawPct: refStat.actualSum > 0 ? (v.value / refStat.actualSum) * 100 : 0,
          }));
          item.ratioCols[c] = { refStat, ratios };
        }
      }
      if (hdr.isDiffCol) {
        const refStat = findRefCol(c, hdr.unit);
        if (refStat) item.diffCols[c] = { refStat };
      }
    }
  }

  return { tableColSums, tableColAvgs, tableRowCounts, allColStats };
}

function collectOutlineYearContext(items) {
  const monthYear = new Map();
  const scan = text => {
    for (const t of extractTokens(text)) {
      if ((t.kind === 'date' && t.year) || t.kind === 'ym') {
        if (!monthYear.has(t.month)) monthYear.set(t.month, t.year);
      }
    }
  };
  for (const item of items) {
    if (item.kind === 'line') scan(item.checkText);
    else for (const r of item.rows) for (const c of r.cells) scan(stripOutlineMarkup(c));
  }
  return monthYear;
}

function collectGroundedOutlineSpans(items, ev, resolveYearFn) {
  const timeSpans = [];
  const dateSpans = [];
  const monthSpans = [];

  const scan = text => {
    const toks = extractTokens(text);
    for (const ts of extractTimeSpansFromLine(text, toks)) {
      // Only accept if both endpoint times exist in memo
      const ok1 = ev.memoTimes.some(m => m.minutes === ts.startMin || (m.ambiguousAmPm && Math.abs(m.minutes - ts.startMin) === 720));
      const ok2 = ev.memoTimes.some(m => m.minutes === ts.endMin || (m.ambiguousAmPm && Math.abs(m.minutes - ts.endMin) === 720));
      if (ok1 && ok2) timeSpans.push(ts);
    }
    for (const ds of extractDateSpansFromLine(text, toks, resolveYearFn)) {
      dateSpans.push(ds);
    }
    for (const ms of extractMonthSpansFromLine(text, toks)) {
      monthSpans.push(ms);
    }
  };

  for (const item of items) {
    if (item.kind === 'line') scan(item.checkText);
    else for (const r of item.rows) for (const c of r.cells) scan(stripOutlineMarkup(c));
  }
  return { timeSpans, dateSpans, monthSpans };
}

function collectSequentialOrdinals(items) {
  const seenByUnit = new Map();
  const scan = text => {
    for (const t of extractTokens(text)) {
      if (t.kind === 'num' && Number.isInteger(t.value) && t.value >= 1) {
        const cu = canonUnit(t.unit);
        if (ORDINAL_UNITS.has(cu)) {
          if (!seenByUnit.has(cu)) seenByUnit.set(cu, new Set());
          seenByUnit.get(cu).add(t.value);
        }
      }
    }
  };
  for (const item of items) {
    if (item.kind === 'line') scan(item.checkText);
    else for (const r of item.rows) {
      if (r.isHeader || r.isTotal || r.isAvg) continue;
      for (const c of r.cells) scan(stripOutlineMarkup(c));
    }
  }
  const seqMax = new Map();
  for (const [cu, set] of seenByUnit) {
    let k = 0;
    while (set.has(k + 1)) k++;
    if (k >= 1) seqMax.set(cu, k);
  }
  return seqMax;
}

function isCountPhrase(text, tok) {
  const before = text.slice(Math.max(0, tok.start - 6), tok.start);
  const after = text.slice(tok.end, Math.min(text.length, tok.end + 10));
  if (/(?:총|누적|모두|약|합계|전체)\s*$/.test(before)) return true;
  if (/^\s*(?:동안|운영|실시|진행|개최|참여|방문|이상|이하|미만|초과|가량|정도|연속)/.test(after)) return true;
  return false;
}

function stripLeadingListMarker(text, seqState) {
  const m = text.match(/^(?:(\d+)\.\s+|(\d+)\)\s+|\((\d+)\)\s+)/);
  if (!m) return { text, offset: 0 };
  const n = +(m[1] || m[2] || m[3]);
  const kind = m[1] ? 'dot' : m[2] ? 'rparen' : 'parens';
  const expected = (seqState[kind] || 0) + 1;
  if (n === 1 || n === expected) {
    seqState[kind] = n;
    return { text: text.slice(m[0].length), offset: m[0].length };
  }
  return { text, offset: 0 };
}

function pctMatches(val, rawPct, hasDecimal) {
  if (hasDecimal) return numEq(val, round1(rawPct));
  return numEq(val, round1(rawPct)) || numEq(val, Math.round(rawPct));
}

function avgMatches(val, rawAvg, unit, hasDecimal) {
  if (numEq(val, roundClean(rawAvg))) return true;
  if (numEq(val, round1(rawAvg))) return true;
  if (!hasDecimal && canonUnit(unit) === '원' && numEq(val, Math.round(rawAvg))) return true;
  return false;
}

function isClaimDirectlyInMemo(ev, claims, val, unit, checkText) {
  const cu = canonUnit(unit);
  return ev.memoClaims.some(mc => {
    if (!numEq(mc.value, val) || !unitsCompatible(mc.unit, unit)) return false;
    // Check that every active claim type in outline is also present in memo's claim
    if (claims.avg && !mc.claims.avg) return false;
    if (claims.sum && !mc.claims.sum) return false;
    if (claims.max && !mc.claims.max) return false;
    if (claims.min && !mc.claims.min) return false;
    if (claims.diff && !mc.claims.diff) return false;
    if (claims.ratio && !mc.claims.ratio) return false;
    if (claims.multiple && !mc.claims.multiple) return false;
    if (claims.perUnit) {
      if (!mc.claims.perUnit) {
        if (!(claims.avg && mc.claims.avg && ['회', '개월'].includes(claims.perUnit.divisorUnit))) {
          return false;
        }
      } else {
        if (mc.claims.perUnit.divisorUnit !== claims.perUnit.divisorUnit) return false;
        // If memo's per-unit claim is for a specific item (e.g. '다과 1인당 3천원'), require that item to be mentioned
        const memoSubj = mc.claims.perUnit.qualifier;
        if (memoSubj && !checkText.includes(memoSubj)) {
          return false;
        }
      }
    }
    if (claims.duration && !mc.claims.duration && !['일', '개월', '시간', '분'].includes(cu)) return false;
    return true;
  });
}

function findNamedRowsInText(allColStats, text, targetCu, { requireGrounded = true } = {}) {
  let best = null;
  for (const stat of allColStats) {
    if (requireGrounded && !stat.allGrounded) continue;
    if (targetCu && targetCu !== '%' && stat.canonUnit !== targetCu) continue;
    const matched = stat.vals.filter(v => v.labels.some(lb => labelMatchesText(lb, text)));
    if (matched.length > 0 && (!best || matched.length > best.matched.length)) {
      best = { stat, matched };
    }
  }
  return best;
}

function findNamedPairForDiff(allColStats, ev, checkText, parentText, targetCu) {
  const identifyBaseline = (a, b) => {
    // Check which label appears immediately before '보다' or '대비' in checkText
    const m = checkText.match(/([^\s,;()]{1,20})(?:\([^)]*\))?\s*(?:보다|대비)/);
    if (m) {
      const baseText = m[1];
      const aLabels = a.labels || [a.label];
      const bLabels = b.labels || [b.label];
      const aIsBase = aLabels.some(lb => labelMatchesText(lb, baseText));
      const bIsBase = bLabels.some(lb => labelMatchesText(lb, baseText));
      if (bIsBase && !aIsBase) return { subj: a, base: b };
      if (aIsBase && !bIsBase) return { subj: b, base: a };
    }
    return { subj: null, base: null };
  };

  // Prefer fully grounded table columns first so a typoed table cell doesn't corrupt valid prose checks
  const orderedStats = [
    ...allColStats.filter(s => s.allGrounded),
    ...allColStats.filter(s => !s.allGrounded),
  ];

  // Try grounded table columns first
  for (const stat of orderedStats.filter(s => s.allGrounded)) {
    if (targetCu && stat.canonUnit !== targetCu) continue;
    const curMatches = stat.vals.filter(v => v.labels.some(lb => labelMatchesText(lb, checkText)));
    if (curMatches.length >= 2) {
      const { subj, base } = identifyBaseline(curMatches[0], curMatches[1]);
      return { stat, a: curMatches[0], b: curMatches[1], subj, base };
    }
    if (curMatches.length === 1 && parentText) {
      const parentMatches = stat.vals.filter(v =>
        v.rowIdx !== curMatches[0].rowIdx &&
        v.labels.some(lb => labelMatchesText(lb, parentText))
      );
      if (parentMatches.length >= 1) {
        const { subj, base } = identifyBaseline(parentMatches[0], curMatches[0]);
        return { stat, a: parentMatches[0], b: curMatches[0], subj: subj || parentMatches[0], base: base || curMatches[0] };
      }
    }
  }
  // Fallback: memo labeled items (when no grounded table matches)
  const memoSameUnit = ev.memoLabeledItems.filter(it => !targetCu || it.canonUnit === targetCu);
  if (memoSameUnit.length >= 2) {
    const curM = memoSameUnit.filter(it => labelMatchesText(it.label, checkText));
    if (curM.length >= 2) {
      const { subj, base } = identifyBaseline(curM[0], curM[1]);
      return { stat: null, a: curM[0], b: curM[1], subj, base };
    }
    if (curM.length === 1 && parentText) {
      const parM = memoSameUnit.filter(it => !numEq(it.value, curM[0].value) && labelMatchesText(it.label, parentText));
      if (parM.length >= 1) {
        const { subj, base } = identifyBaseline(parM[0], curM[0]);
        return { stat: null, a: parM[0], b: curM[0], subj: subj || parM[0], base: base || curM[0] };
      }
    }
  }
  // Last resort: ungrounded table columns
  for (const stat of orderedStats.filter(s => !s.allGrounded)) {
    if (targetCu && stat.canonUnit !== targetCu) continue;
    const curMatches = stat.vals.filter(v => v.labels.some(lb => labelMatchesText(lb, checkText)));
    if (curMatches.length >= 2) {
      const { subj, base } = identifyBaseline(curMatches[0], curMatches[1]);
      return { stat, a: curMatches[0], b: curMatches[1], subj, base };
    }
    if (curMatches.length === 1 && parentText) {
      const parentMatches = stat.vals.filter(v =>
        v.rowIdx !== curMatches[0].rowIdx &&
        v.labels.some(lb => labelMatchesText(lb, parentText))
      );
      if (parentMatches.length >= 1) {
        const { subj, base } = identifyBaseline(parentMatches[0], curMatches[0]);
        return { stat, a: parentMatches[0], b: curMatches[0], subj: subj || parentMatches[0], base: base || curMatches[0] };
      }
    }
  }
  return null;
}

function findDifference(ev, targetVal, targetUnit, lineTokens, tableColSums) {
  const targetCu = canonUnit(targetUnit);
  const cands = ev.memoNumbers.filter(m => !targetCu || m.canonUnit === targetCu);
  if (cands.length < 2) return null;

  const lineVals = new Set(
    lineTokens
      .filter(t => t.kind === 'num' && (!targetCu || canonUnit(t.unit) === targetCu))
      .map(t => t.value)
  );
  const colValSets = tableColSums
    .filter(s => !targetCu || canonUnit(s.unit) === targetCu)
    .map(s => new Set(s.vals.map(v => v.value)));

  let best = null;
  let bestScore = -1;
  for (let a = 0; a < cands.length; a++) {
    for (let b = a + 1; b < cands.length; b++) {
      const va = cands[a].value;
      const vb = cands[b].value;
      if (numEq(va, vb)) continue;
      if (!numEq(Math.abs(va - vb), targetVal)) continue;
      const hi = Math.max(va, vb);
      const lo = Math.min(va, vb);
      let score = 0;
      if (lineVals.has(hi)) score += 4;
      if (lineVals.has(lo)) score += 4;
      if (colValSets.some(set => set.has(hi) && set.has(lo))) score += 2;
      if (score > bestScore) {
        bestScore = score;
        best = { hi, lo };
      }
    }
  }
  return best ? `${fmtNum(best.hi)} - ${fmtNum(best.lo)}` : null;
}

function findDurationMatch(val, unit, checkText, lineTokens, ev, outlineSpans, resolveYearFn) {
  const cu = canonUnit(unit);
  if (cu === '시간' || cu === '분') {
    const lineSpans = extractTimeSpansFromLine(checkText, lineTokens);
    const pool = [...lineSpans, ...ev.memoTimeSpans, ...outlineSpans.timeSpans];
    if (!pool.length) return { matched: false, expected: null };
    for (const s of pool) {
      const target = cu === '시간' ? s.hours : s.diffMin;
      if (numEq(val, target)) return { matched: true, how: s.how };
    }
    const exp = cu === '시간' ? pool[0].hours : pool[0].diffMin;
    return { matched: false, expected: `${fmtNum(exp)}${cu}` };
  }
  if (cu === '일') {
    const lineSpans = extractDateSpansFromLine(checkText, lineTokens, resolveYearFn);
    const pool = [...lineSpans, ...ev.memoDateSpans, ...outlineSpans.dateSpans];
    if (!pool.length) return { matched: false, expected: null };
    for (const s of pool) {
      if (numEq(val, s.days)) return { matched: true, how: s.how };
    }
    return { matched: false, expected: `${fmtNum(pool[0].days)}일` };
  }
  if (cu === '개월') {
    const lineSpans = extractMonthSpansFromLine(checkText, lineTokens);
    const pool = [...lineSpans, ...ev.memoMonthSpans, ...outlineSpans.monthSpans];
    if (!pool.length) return { matched: false, expected: null };
    for (const s of pool) {
      if (numEq(val, s.months)) return { matched: true, how: s.how };
    }
    return { matched: false, expected: `${fmtNum(pool[0].months)}개월` };
  }
  return { matched: false, expected: null };
}

function verifyAvgOrPerUnit(claims, val, unit, hasDecimal, ev, tableColSums, tableColAvgs, outlineSpans) {
  const cu = canonUnit(unit);
  const tableAvgCands = [];
  const perUnitCands = [];

  // 1. Table column averages & memo group averages
  for (const a of tableColAvgs) {
    if (!unitsCompatible(a.unit, unit)) continue;
    tableAvgCands.push({ expected: a.avg, raw: a.stat.actualSum / a.stat.vals.length, how: a.how });
  }
  // 문서에 그 단위의 표가 있으면 표로만 평균을 따진다(메모의 다른 묶음과 우연히 맞는 값을 통과시키지 않게)
  const hasTableAvg = tableAvgCands.length > 0;
  for (const g of ev.memoGroups) {
    if (hasTableAvg || !unitsCompatible(g.unit, unit)) continue;
    tableAvgCands.push({ expected: g.avg, raw: g.sum / g.vals.length, how: g.avgHow });
  }

  // 2. Sum ÷ memo count/people/months (when perUnit cue like 1인당/회당/월평균 is present)
  if (claims.perUnit) {
    const divCu = claims.perUnit.divisorUnit;
    const qual = claims.perUnit.qualifier;
    const sums = [
      ...tableColSums.filter(s => unitsCompatible(s.unit, unit)).map(s => ({ sum: s.sum, writtenSum: s.stat?.writtenSum || null, unit: s.unit })),
      ...ev.memoGroups.filter(g => unitsCompatible(g.unit, unit)).map(g => ({ sum: g.sum, writtenSum: null, unit: g.unit })),
    ];

    const divisors = [];
    const seenDiv = new Set();
    const addDiv = (v, priority) => {
      if (v > 0 && !seenDiv.has(v)) {
        seenDiv.add(v);
        divisors.push({ value: v, priority });
      }
    };

    if (qual) {
      for (const li of ev.memoLabeledItems) {
        if (li.canonUnit === divCu && labelMatchesText(qual, li.label)) addDiv(li.value, 10);
      }
    }
    if (divisors.length === 0) {
      for (const m of ev.memoNumbers) {
        if (m.canonUnit === divCu && m.value > 0) addDiv(m.value, 5);
      }
      for (const s of tableColSums) {
        if (canonUnit(s.unit) === divCu && s.sum > 0) addDiv(s.sum, 4);
      }
      if (divCu === '개월') {
        for (const ms of [...ev.memoMonthSpans, ...outlineSpans.monthSpans]) addDiv(ms.months, 6);
      }
      if (divCu === '일') {
        for (const ds of [...ev.memoDateSpans, ...outlineSpans.dateSpans]) addDiv(ds.days, 6);
      }
    }

    for (const s of sums) {
      for (const d of divisors) {
        const raw = s.sum / d.value;
        perUnitCands.push({
          expected: cu === '원' && Number.isInteger(roundClean(raw)) ? roundClean(raw) : round1(raw),
          raw,
          how: `${fmtNum(s.sum)} ÷ ${fmtNum(d.value)}`,
        });
        // Requirement 4: if table's written total was already flagged wrong, don't cascade warnings onto 1인당 derived from it
        if (s.writtenSum && !numEq(s.writtenSum, s.sum)) {
          const wRaw = s.writtenSum / d.value;
          perUnitCands.push({
            expected: cu === '원' && Number.isInteger(roundClean(wRaw)) ? roundClean(wRaw) : round1(wRaw),
            raw: wRaw,
            how: `${fmtNum(s.writtenSum)} ÷ ${fmtNum(d.value)}`,
          });
        }
      }
    }
  }

  // Prefer per-unit division (e.g. '1인당' = sum ÷ people) over table-row average;
  // for '회당'/'월평균'/'평균', prefer table-row average expression '(a + b + c) ÷ N'.
  const preferPerUnit = claims.perUnit && !['회', '개월'].includes(claims.perUnit.divisorUnit);
  const candidates = preferPerUnit
    ? [...perUnitCands, ...tableAvgCands]
    : hasTableAvg ? tableAvgCands : [...tableAvgCands, ...perUnitCands];

  for (const c of candidates) {
    if (avgMatches(val, c.raw, unit, hasDecimal)) {
      return { ok: true, how: c.how };
    }
  }

  if (candidates.length > 0) {
    const best = candidates[0];
    const disp = cu === '원' && Number.isInteger(roundClean(best.raw))
      ? fmtNum(roundClean(best.raw))
      : fmtNum(round1(best.raw));
    return { ok: false, how: `셈하면 ${disp}${fmtUnitSuffix(unit)}` };
  }
  return { ok: false, how: '셈할 근거를 못 정함' };
}

function verifyExtrema(claims, val, unit, clauseText, allColStats, ev) {
  const isMax = claims.max;
  const cu = canonUnit(unit);

  // Special case: extrema on ratio (%) like '강사비가 67.4%로 가장 큰 비중'
  if (cu === '%') {
    const named = findNamedRowsInText(allColStats, clauseText, null, { requireGrounded: true });
    const candStats = named ? [named.stat] : allColStats.filter(s => s.allGrounded && s.table.ratioCols.some(Boolean));
    if (candStats.length === 1) {
      const st = candStats[0];
      const pcts = st.vals.map(v => round1((v.value / st.actualSum) * 100));
      const target = isMax ? Math.max(...pcts) : Math.min(...pcts);
      if (numEq(val, target) || (!String(val).includes('.') && numEq(val, Math.round(target)))) {
        return { ok: true, how: `${isMax ? '최대' : '최소'}(${pcts.map(fmtNum).join(', ')})` };
      }
      // Requirement 4: allow writtenSum-derived ratio extrema when writtenSum itself is already flagged wrong
      if (st.writtenSum && !numEq(st.writtenSum, st.actualSum)) {
        const wPcts = st.vals.map(v => round1((v.value / st.writtenSum) * 100));
        const wTarget = isMax ? Math.max(...wPcts) : Math.min(...wPcts);
        if (numEq(val, wTarget) || (!String(val).includes('.') && numEq(val, Math.round(wTarget)))) {
          return { ok: true, how: `${isMax ? '최대' : '최소'}(${wPcts.map(fmtNum).join(', ')})` };
        }
      }
      return { ok: false, how: `셈하면 ${fmtNum(target)}%` };
    }
    return { ok: false, how: '셈할 근거를 못 정함' };
  }

  // 1. Grounded table columns with matching unit
  const groundedCols = allColStats.filter(s => s.allGrounded && s.canonUnit === cu && s.vals.length >= 2);
  if (groundedCols.length >= 1) {
    let chosen = groundedCols.length === 1 ? groundedCols[0] : null;
    if (!chosen) {
      const byLabel = groundedCols.filter(s => s.vals.some(v => v.labels.some(lb => labelMatchesText(lb, clauseText))));
      if (byLabel.length === 1) chosen = byLabel[0];
    }
    if (chosen) {
      const target = isMax ? chosen.maxVal : chosen.minVal;
      if (numEq(val, target)) {
        const listStr = chosen.vals.map(v => fmtNum(v.rawVal)).join(', ');
        return { ok: true, how: `${isMax ? '최대' : '최소'}(${listStr})` };
      }
      return { ok: false, how: `셈하면 ${fmtNum(target)}${fmtUnitSuffix(unit)}` };
    }
    return { ok: false, how: '셈할 근거를 못 정함' };
  }

  // 2. Memo groups with matching unit
  const grpCands = ev.memoGroups.filter(g => g.unit === cu);
  if (grpCands.length === 1) {
    const g = grpCands[0];
    const target = isMax ? g.max : g.min;
    if (numEq(val, target)) {
      return { ok: true, how: `${isMax ? '최대' : '최소'}(${g.extremaHow})` };
    }
    return { ok: false, how: `셈하면 ${fmtNum(target)}${fmtUnitSuffix(unit)}` };
  }

  // 3. Fallback: ungrounded table columns only when no memo group exists
  const anyCols = allColStats.filter(s => !s.allGrounded && s.canonUnit === cu && s.vals.length >= 2);
  if (anyCols.length === 1) {
    const chosen = anyCols[0];
    const target = isMax ? chosen.maxVal : chosen.minVal;
    if (numEq(val, target)) {
      const listStr = chosen.vals.map(v => fmtNum(v.rawVal)).join(', ');
      return { ok: true, how: `${isMax ? '최대' : '최소'}(${listStr})` };
    }
    return { ok: false, how: `셈하면 ${fmtNum(target)}${fmtUnitSuffix(unit)}` };
  }

  return { ok: false, how: '셈할 근거를 못 정함' };
}

function verifyRatioProse(val, hasDecimal, checkText, allColStats, ev = null) {
  // 「10명 중 8명(80%)」: 두 수가 모두 메모에 있고 단위가 같을 때만
  const part = ev && checkText.match(/([\d,.]+)\s*([가-힣]{1,2})\s*중(?:에서?)?\s*([\d,.]+)\s*([가-힣]{1,2})/);
  if (part) {
    const whole = Number(part[1].replace(/,/g, '')), piece = Number(part[3].replace(/,/g, ''));
    const u = canonUnit(part[2]);
    if (whole > 0 && piece <= whole && isNumInMemo(ev, whole, u) && isNumInMemo(ev, piece, u)) {
      const pct = (piece / whole) * 100;
      return pctMatches(val, pct, hasDecimal)
        ? { ok: true, how: `${fmtNum(piece)} ÷ ${fmtNum(whole)} × 100` }
        : { ok: false, how: `셈하면 ${fmtNum(round1(pct))}%` };
    }
  }
  const named = findNamedRowsInText(allColStats, checkText, null, { requireGrounded: true });
  if (!named) return { ok: false, how: '셈할 근거를 못 정함' };
  const { stat, matched } = named;
  if (stat.actualSum <= 0) return { ok: false, how: '셈할 근거를 못 정함' };

  const numer = roundClean(matched.reduce((s, r) => s + r.value, 0));
  const rawPct = (numer / stat.actualSum) * 100;
  const numerExpr = matched.length === 1
    ? fmtNum(matched[0].rawVal)
    : `(${matched.map(r => fmtNum(r.rawVal)).join(' + ')})`;

  if (pctMatches(val, rawPct, hasDecimal)) {
    return { ok: true, how: `${numerExpr} ÷ ${fmtNum(stat.rawSum)} × 100` };
  }
  // Requirement 4: if table's written total was already wrong, don't cascade warnings to prose ratio computed from written total
  if (stat.writtenSum && !numEq(stat.writtenSum, stat.actualSum)) {
    const wPct = (numer / stat.writtenSum) * 100;
    if (pctMatches(val, wPct, hasDecimal)) {
      return { ok: true, how: `${numerExpr} ÷ ${fmtNum(stat.writtenSum)} × 100` };
    }
  }
  return { ok: false, how: `셈하면 ${fmtNum(round1(rawPct))}%` };
}

function verifyMultiple(val, hasDecimal, checkText, parentText, allColStats, ev) {
  const pair = findNamedPairForDiff(allColStats, ev, checkText, parentText, '');
  if (pair) {
    const va = pair.a.value, vb = pair.b.value;
    if (va > 0 && vb > 0) {
      const hi = Math.max(va, vb), lo = Math.min(va, vb);
      const ratio = hi / lo;
      if (numEq(val, roundClean(ratio)) || numEq(val, round1(ratio))) {
        return { ok: true, how: `${fmtNum(hi)} ÷ ${fmtNum(lo)}` };
      }
      return { ok: false, how: `셈하면 ${fmtNum(round1(ratio))}배` };
    }
  }
  return { ok: false, how: '셈할 근거를 못 정함' };
}

export function checkNumbers({ outline = '', sources = [], today = new Date() } = {}) {
  const todayDate = today instanceof Date ? today : new Date(today);
  const ev = buildSourceEvidence(sources, todayDate);
  const items = parseOutline(outline);
  const { tableColSums, tableColAvgs, tableRowCounts, allColStats } = analyzeTables(items, ev);
  const outlineMonthYear = collectOutlineYearContext(items);

  const resolveYear = (month, day, explicitYear) => {
    if (explicitYear) return explicitYear;
    if (outlineMonthYear.has(month)) return outlineMonthYear.get(month);
    if (ev.memoMonthYears.has(month)) return ev.memoMonthYears.get(month);
    const w = ev.memoWeeklyDates.get(`${month}-${day}`);
    if (w && w.year) return w.year;
    return ev.todayYear;
  };

  const outlineSpans = collectGroundedOutlineSpans(items, ev, resolveYear);
  const seqOrdinals = collectSequentialOrdinals(items);

  const inMemo = [];
  const computed = [];
  const unknown = [];
  const push = (bucket, entry) => bucket.push(entry);

  const classifyToken = (tok, ctx) => {
    const { lineText, checkText, parentText, lineTokens, table, row, colIdx, lineProducts } = ctx;

    // 1. Phone
    if (tok.kind === 'phone') {
      const entry = { text: tok.text, value: tok.value, unit: tok.unit, line: lineText, how: '' };
      if (ev.memoPhones.has(tok.value)) push(inMemo, entry);
      else push(unknown, entry);
      return;
    }

    // 2. Date
    if (tok.kind === 'date') {
      const y = resolveYear(tok.month, tok.day, tok.year);
      const val = y * 10000 + tok.month * 100 + tok.day;
      const base = { text: tok.text, value: val, unit: '날짜', line: lineText, how: '' };

      if (!validDate(y, tok.month, tok.day)) {
        push(unknown, { ...base, how: '달력에 없는 날짜' });
        return;
      }
      if (tok.dow) {
        const realDow = getDow(y, tok.month, tok.day);
        if (tok.dow !== realDow) {
          push(unknown, { ...base, how: '요일이 달력과 다름' });
          return;
        }
      }
      if (tok.explicitYear && !ev.allowedYears.has(tok.year)) {
        push(unknown, base);
        return;
      }

      const md = `${tok.month}-${tok.day}`;
      const isToday = (y === ev.todayYear && tok.month === ev.todayMonth && tok.day === ev.todayDay);
      if (isToday) {
        if (tok.dow) push(computed, { ...base, how: `오늘 날짜 · 달력(${tok.dow})` });
        else push(inMemo, base);
        return;
      }
      if (ev.memoDates.has(md)) {
        const dowInMemo = ev.memoDateDows.get(md)?.has(tok.dow);
        if (tok.dow && !dowInMemo) push(computed, { ...base, how: `${y}년 달력(${tok.dow})` });
        else push(inMemo, base);
        return;
      }
      const wk = ev.memoWeeklyDates.get(md);
      if (wk) {
        push(computed, { ...base, how: wk.how });
        return;
      }
      push(unknown, base);
      return;
    }

    // 3. Year + Month
    if (tok.kind === 'ym') {
      const base = { text: tok.text, value: tok.year * 100 + tok.month, unit: '연월', line: lineText, how: '' };
      if (ev.allowedYears.has(tok.year) && ev.memoMonths.has(tok.month)) push(inMemo, base);
      else push(unknown, base);
      return;
    }

    // 4. Year
    if (tok.kind === 'year') {
      const base = { text: tok.text, value: tok.year, unit: '년', line: lineText, how: '' };
      if (ev.allowedYears.has(tok.year)) push(inMemo, base);
      else push(unknown, base);
      return;
    }

    // 5. Month
    if (tok.kind === 'month') {
      const base = { text: tok.text, value: tok.month, unit: '월', line: lineText, how: '' };
      if (ev.memoMonths.has(tok.month)) push(inMemo, base);
      else push(unknown, base);
      return;
    }

    // 6. Time
    if (tok.kind === 'time') {
      const base = { text: tok.text, value: tok.minutes, unit: '시각', line: lineText, how: '' };
      const hit = ev.memoTimes.some(m =>
        m.minutes === tok.minutes ||
        ((m.ambiguousAmPm || tok.ambiguousAmPm) && Math.abs(m.minutes - tok.minutes) === 720)
      );
      if (hit) push(inMemo, base);
      else push(unknown, base);
      return;
    }

    // 7. Number
    if (tok.kind === 'num') {
      const hdr = (table && colIdx != null) ? (table.colHeaders[colIdx] || { unit: '', scale: 1 }) : { unit: '', scale: 1 };
      const unit = tok.unit || hdr.unit || '';
      const cu = canonUnit(unit);
      const val = (!tok.unit && hdr.scale > 1) ? roundClean(tok.value * hdr.scale) : tok.value;
      const displayText = (!tok.unit && hdr.rawUnit) ? `${tok.text}${hdr.rawUnit}` : tok.text;
      const base = { text: displayText, value: val, unit, line: lineText, how: '' };

      // Skip first-column sequential order numbers (1, 2, 3...)
      if (table && row && !row.isTotal && !row.isAvg && colIdx === 0 && table.skipCol0Seq) {
        return;
      }

      // Table Total Row ('계' / '합계')
      if (table && row && row.isTotal) {
        if (hdr.isRatioCol) {
          if (numEq(val, 100)) {
            push(computed, { ...base, how: '합계 비율' });
          } else {
            push(unknown, { ...base, how: '셈하면 100%' });
          }
          return;
        }
        const stat = table.colStats[colIdx];
        if (stat) {
          if (!numEq(val, stat.actualSum)) {
            const actualDisplay = stat.scale > 1 ? `${fmtNum(stat.rawSum)}${hdr.rawUnit || ''}` : fmtNum(stat.actualSum);
            push(unknown, { ...base, how: `더하면 ${actualDisplay}` });
            return;
          }
          if (stat.allGrounded) {
            push(computed, { ...base, how: stat.sumHow });
            return;
          }
          push(unknown, { ...base, how: '표 안의 값이 메모에 없음' });
          return;
        }
        const afterTok = checkText.slice(tok.end);
        const isRowCountCell = ROW_COUNT_UNITS.has(cu) || !cu || (cu === '개' && ROW_COUNT_NOUN_RE.test(afterTok));
        if (table.dataRowCount >= 2 && isRowCountCell) {
          if (numEq(val, table.dataRowCount)) {
            push(computed, { ...base, how: `표 ${table.dataRowCount}줄` });
            return;
          }
          push(unknown, { ...base, how: `표는 ${table.dataRowCount}줄` });
          return;
        }
      }

      // Table Average Row ('평균')
      if (table && row && row.isAvg) {
        const stat = table.colStats[colIdx];
        if (stat) {
          if (stat.allGrounded && avgMatches(val, stat.actualSum / stat.vals.length, unit, tok.hasDecimal)) {
            push(computed, { ...base, how: stat.avgHow });
            return;
          }
          push(unknown, { ...base, how: `셈하면 ${fmtNum(stat.avgRounded1)}${fmtUnitSuffix(unit)}` });
          return;
        }
      }

      // Table Diff Column / Signed Delta Cell (+7, +6, -3)
      if (table && row && !row.isTotal && !row.isAvg && (hdr.isDiffCol || tok.sign)) {
        const diffInfo = table.diffCols[colIdx];
        const refStat = diffInfo ? diffInfo.refStat : table.colStats.find(s => s && unitsCompatible(s.unit, unit));
        if (refStat && row.dataRowIdx >= 1) {
          const curE = refStat.valByRowIdx.get(row.dataRowIdx);
          const prevE = refStat.valByRowIdx.get(row.dataRowIdx - 1);
          if (curE && prevE) {
            const actualDiff = roundClean(curE.value - prevE.value);
            const matched = tok.sign
              ? numEq(val, actualDiff)
              : (numEq(val, actualDiff) || numEq(val, Math.abs(actualDiff)));
            if (matched) {
              push(computed, { ...base, how: `${fmtNum(curE.rawVal)} - ${fmtNum(prevE.rawVal)}` });
            } else {
              const signStr = actualDiff > 0 ? '+' : '';
              push(unknown, { ...base, how: `셈하면 ${signStr}${fmtNum(actualDiff)}${fmtUnitSuffix(unit)}` });
            }
            return;
          }
        }
      }

      // Table Ratio Column (%)
      if (table && row && !row.isTotal && !row.isAvg && hdr.isRatioCol) {
        const ratioInfo = table.ratioCols[colIdx];
        if (ratioInfo && ratioInfo.refStat) {
          const refStat = ratioInfo.refStat;
          const entry = refStat.valByRowIdx.get(row.dataRowIdx);
          if (entry && refStat.actualSum > 0) {
            const rawPct = (entry.value / refStat.actualSum) * 100;
            if (pctMatches(val, rawPct, tok.hasDecimal)) {
              push(computed, { ...base, how: `${fmtNum(entry.rawVal)} ÷ ${fmtNum(refStat.rawSum)} × 100` });
              return;
            }
            // Requirement 4: if total row was wrong, don't cascade warnings onto ratios derived from writtenSum
            if (refStat.writtenSum && !numEq(refStat.writtenSum, refStat.actualSum)) {
              const wPct = (entry.value / refStat.writtenSum) * 100;
              if (pctMatches(val, wPct, tok.hasDecimal)) {
                push(computed, { ...base, how: `${fmtNum(entry.rawVal)} ÷ ${fmtNum(refStat.writtenSum)} × 100` });
                return;
              }
            }
            push(unknown, { ...base, how: `셈하면 ${fmtNum(round1(rawPct))}%` });
            return;
          }
        }
      }

      // Table data cell: same-row multiplication result or time conversion
      if (table && row && !row.isTotal && !row.isAvg) {
        const rowProds = (row.products || []).filter(p => p.formulaColIdx !== colIdx && p.allFactorsInMemo);
        const prodHit = rowProds.find(p => numEq(p.product, val));
        if (prodHit) {
          push(computed, { ...base, how: prodHit.how });
          return;
        }
        // If this cell is in a numeric value column and the row has a memo-grounded formula that gives a different value
        if (rowProds.length === 1 && table.colStats[colIdx] && !isNumInMemo(ev, val, unit)) {
          push(unknown, { ...base, how: `셈하면 ${fmtNum(rowProds[0].product)}${fmtUnitSuffix(unit)}` });
          return;
        }
        const tc = findTimeUnitConversion(ev, val, unit);
        if (tc && !isNumInMemo(ev, val, unit)) {
          push(computed, { ...base, how: tc });
          return;
        }
      }

      // Claim Detection & Strict Verification (Requirement 1)
      const claims = detectClaims(checkText, tok, lineTokens, { hdr, row, unit });

      if (claims.hasAny) {
        // If memo literally states the exact same claim -> inMemo
        if (isClaimDirectlyInMemo(ev, claims, val, unit, checkText)) {
          push(inMemo, base);
          return;
        }

        // 1) Ratio (and optional extrema, e.g. '강사비가 67.4%로 가장 큰 비중')
        if (claims.ratio) {
          const rRes = verifyRatioProse(val, tok.hasDecimal, claims.fullClause, allColStats, ev);
          if (!rRes.ok) {
            push(unknown, { ...base, how: rRes.how });
            return;
          }
          if (claims.max || claims.min) {
            const eRes = verifyExtrema(claims, val, '%', claims.fullClause, allColStats, ev);
            if (!eRes.ok) {
              push(unknown, { ...base, how: eRes.how });
              return;
            }
          }
          push(computed, { ...base, how: rRes.how });
          return;
        }

        // 2) Multiple (N배)
        if (claims.multiple) {
          const mRes = verifyMultiple(val, tok.hasDecimal, checkText, parentText, allColStats, ev);
          if (mRes.ok) push(computed, { ...base, how: mRes.how });
          else push(unknown, { ...base, how: mRes.how });
          return;
        }

        // 3) Average / Per-unit (평균, 1인당, 1회당, 월평균...)
        if (claims.avg || claims.perUnit) {
          const aRes = verifyAvgOrPerUnit(claims, val, unit, tok.hasDecimal, ev, tableColSums, tableColAvgs, outlineSpans);
          if (aRes.ok) push(computed, { ...base, how: aRes.how });
          else push(unknown, { ...base, how: aRes.how });
          return;
        }

        // 4) Extrema (가장 많·적, 최다·최대·최소)
        if (claims.max || claims.min) {
          const eRes = verifyExtrema(claims, val, unit, claims.fullClause, allColStats, ev);
          if (eRes.ok) push(computed, { ...base, how: eRes.how });
          else push(unknown, { ...base, how: eRes.how });
          return;
        }

        // 5) Difference (늘·줄·증가·감소·대비·차이)
        if (claims.diff) {
          // Check explicitly named pair (from current line + parent bullet line) first!
          const pair = findNamedPairForDiff(allColStats, ev, checkText, parentText, cu);
          if (pair) {
            const va = pair.a.value, vb = pair.b.value;
            const hi = Math.max(va, vb), lo = Math.min(va, vb);
            const expectedDiff = roundClean(hi - lo);
            // Direction check when baseline ('X보다') and subject are explicitly identified
            if (pair.subj && pair.base && claims.diffDir !== 'any') {
              const signed = roundClean(pair.subj.value - pair.base.value);
              const dirOk = (claims.diffDir === 'inc' && signed >= 0) || (claims.diffDir === 'dec' && signed <= 0);
              if (!dirOk) {
                const dirWord = signed >= 0 ? '늘어남' : '줄어듦';
                push(unknown, { ...base, how: `셈하면 ${fmtNum(Math.abs(signed))}${fmtUnitSuffix(unit)} ${dirWord}` });
                return;
              }
            }
            if (numEq(Math.abs(val), expectedDiff)) {
              push(computed, { ...base, how: `${fmtNum(hi)} - ${fmtNum(lo)}` });
            } else {
              push(unknown, { ...base, how: `셈하면 ${fmtNum(expectedDiff)}${fmtUnitSuffix(unit)}` });
            }
            return;
          }
          // Fallback: general two-value difference in same unit (no named pair)
          const diffHow = findDifference(ev, Math.abs(val), unit, lineTokens, tableColSums);
          if (diffHow) {
            push(computed, { ...base, how: diffHow });
          } else {
            push(unknown, { ...base, how: '셈할 근거를 못 정함' });
          }
          return;
        }

        // 6) Sum &/or Duration (총·누적·합계·모두 / 기간·일간·개월간·시간)
        if (claims.sum || claims.duration) {
          // 6a. Named items sum in prose (e.g. '심폐소생술·소화기 사용법 교육에 총 100분 배정')
          const named = findNamedRowsInText(allColStats, claims.fullClause, cu, { requireGrounded: true })
            || findNamedRowsInText(allColStats, checkText.slice(0, tok.start), cu, { requireGrounded: true });
          if (named && named.matched.length >= 2) {
            const namedSum = roundClean(named.matched.reduce((s, r) => s + r.value, 0));
            if (numEq(val, namedSum)) {
              push(computed, { ...base, how: named.matched.map(r => fmtNum(r.rawVal)).join(' + ') });
              return;
            }
            if (claims.sum) {
              push(unknown, { ...base, how: `셈하면 ${fmtNum(namedSum)}${fmtUnitSuffix(unit)}` });
              return;
            }
          }

          // 6b. Table column sum
          const sameUnitSums = tableColSums.filter(s => unitsCompatible(s.unit, unit));
          const sumHit = sameUnitSums.find(s => numEq(s.sum, val));
          if (sumHit) {
            push(computed, { ...base, how: sumHit.how });
            return;
          }

          // 6c. Memo group sum (when no grounded table sum exists for this unit)
          const sameUnitGrps = ev.memoGroups.filter(g => unitsCompatible(g.unit, unit));
          if (claims.sum && sameUnitSums.length === 0) {
            const grpHit = sameUnitGrps.find(g => numEq(g.sum, val));
            if (grpHit) {
              push(computed, { ...base, how: grpHit.sumHow });
              return;
            }
          }

          // 6d. Duration span (time / date / month)
          if (claims.duration || ['일', '개월', '시간', '분'].includes(cu)) {
            const dRes = findDurationMatch(val, unit, checkText, lineTokens, ev, outlineSpans, resolveYear);
            if (dRes.matched) {
              push(computed, { ...base, how: dRes.how });
              return;
            }
            if (dRes.expected) {
              push(unknown, { ...base, how: `셈하면 ${dRes.expected}` });
              return;
            }
          }

          // 6e. Row count with '총' (e.g. '총 3개 과정', '총 4회')
          const afterTok = checkText.slice(tok.end);
          if (claims.sum && (ROW_COUNT_UNITS.has(cu) || (cu === '개' && ROW_COUNT_NOUN_RE.test(afterTok)))) {
            if (tableRowCounts.has(val)) {
              push(computed, { ...base, how: `표 ${val}줄` });
              return;
            }
          }

          // 6f. Actual expected sum exists -> report mismatch!
          if (sameUnitSums.length > 0) {
            push(unknown, { ...base, how: `셈하면 ${fmtNum(sameUnitSums[0].sum)}${fmtUnitSuffix(unit)}` });
            return;
          }
          if (sameUnitGrps.length > 0) {
            push(unknown, { ...base, how: `셈하면 ${fmtNum(sameUnitGrps[0].sum)}${fmtUnitSuffix(unit)}` });
            return;
          }

          // 6g. Narrow fallback: plain '총'/'모두' (NOT 누적/합계/총액) with NO sum/duration/group basis for that unit,
          // and value is directly in memo with exact same unit (e.g. '찜기 마련(총 4대)' when memo says '다음엔 4대로').
          if (claims.sum && !claims.sumStrict && !claims.duration && cu && ev.memoNumbers.some(m => numEq(m.value, val) && m.canonUnit === cu)) {
            push(inMemo, base);
            return;
          }

          push(unknown, { ...base, how: '셈할 근거를 못 정함' });
          return;
        }
      }

      // --- Non-claimed ordinary number ---
      // 1) Directly in memo
      if (isNumInMemo(ev, val, unit)) {
        push(inMemo, base);
        return;
      }

      // 2) Time-unit conversion (1시간 <-> 60분)
      const tc = findTimeUnitConversion(ev, val, unit);
      if (tc) {
        push(computed, { ...base, how: tc });
        return;
      }

      // 3) Same-line multiplication result in prose (e.g. '300,000원×2명 = 600,000원')
      if (lineProducts && lineProducts.length > 0) {
        const pHit = lineProducts.find(p =>
          p.allFactorsInMemo &&
          (tok.end <= p.start || tok.start >= p.end) &&
          numEq(p.product, val)
        );
        if (pHit) {
          push(computed, { ...base, how: pHit.how });
          return;
        }
      }

      // 4) Named-item sum in prose (without '총', e.g. '심폐소생술·소화기 사용법 100분')
      const named = findNamedRowsInText(allColStats, checkText, cu, { requireGrounded: true });
      if (named && named.matched.length >= 2) {
        const namedSum = roundClean(named.matched.reduce((s, r) => s + r.value, 0));
        if (numEq(val, namedSum)) {
          push(computed, { ...base, how: named.matched.map(r => fmtNum(r.rawVal)).join(' + ') });
          return;
        }
      }

      // 5) Duration span without explicit claim word (e.g. '10:00~12:00 (2시간)', '3개월')
      if (['일', '개월', '시간', '분'].includes(cu)) {
        const dRes = findDurationMatch(val, unit, checkText, lineTokens, ev, outlineSpans, resolveYear);
        if (dRes.matched) {
          push(computed, { ...base, how: dRes.how });
          return;
        }
      }

      // 6) Table column sum
      const sumHit = tableColSums.find(s => numEq(s.sum, val) && unitsCompatible(s.unit, unit));
      if (sumHit) {
        push(computed, { ...base, how: sumHit.how });
        return;
      }

      // 7) Row count (회차 수, 종류 수, '3개 과정', '3개 항목')
      const afterTok = checkText.slice(tok.end);
      if ((ROW_COUNT_UNITS.has(cu) || (cu === '개' && ROW_COUNT_NOUN_RE.test(afterTok))) && tableRowCounts.has(val)) {
        push(computed, { ...base, how: `표 ${val}줄` });
        return;
      }

      // 8) Sequential ordinal starting from 1 (e.g. '1회 송편', '2회 인절미') -> skip
      if (ORDINAL_UNITS.has(cu) && Number.isInteger(val) && val >= 1 && !isCountPhrase(checkText, tok)) {
        const maxSeq = seqOrdinals.get(cu) || 0;
        const memoMax = ev.memoOrdinalMax.get(cu) || 0;
        if (val <= maxSeq && (memoMax === 0 || val <= memoMax)) {
          return;
        }
      }

      push(unknown, base);
    }
  };

  const listSeqState = {};
  let parentBulletText = '';

  for (const item of items) {
    if (item.kind === 'line') {
      if (item.isSubheading) parentBulletText = '';
      const stripped = stripLeadingListMarker(item.checkText, listSeqState);
      const isSubBullet = /^[-–—]\s+/.test(stripped.text);
      const parentText = isSubBullet ? parentBulletText : '';
      if (/^[□ㅇ]\s+/.test(stripped.text)) {
        parentBulletText = stripped.text;
      }

      const toks = extractTokens(stripped.text);
      const lineProducts = extractProductsFromText(stripped.text, toks, ev);
      for (const tok of toks) {
        classifyToken(tok, {
          lineText: item.rawLine,
          checkText: stripped.text,
          parentText,
          lineTokens: toks,
          lineProducts,
          table: null,
          row: null,
          colIdx: null,
        });
      }
    } else if (item.kind === 'table') {
      parentBulletText = '';
      for (const row of item.rows) {
        if (row.isPhoto) continue;
        const cellToks = row.cells.map((cell, colIdx) => {
          const hdr = (!row.isHeader && item.colHeaders[colIdx]) || {};
          const cleaned = stripOutlineMarkup(cell);
          return { colIdx, cleaned, toks: extractTokens(cleaned, { isDateCol: !!hdr.isDateCol }) };
        });
        const rowTokens = cellToks.flatMap(x => x.toks);
        for (const { colIdx, cleaned, toks } of cellToks) {
          for (const tok of toks) {
            classifyToken(tok, {
              lineText: row.rawLine,
              checkText: cleaned,
              parentText: '',
              lineTokens: toks,
              lineProducts: [],
              table: row.isHeader ? null : item,
              row: row.isHeader ? null : row,
              colIdx: row.isHeader ? null : colIdx,
            });
          }
        }
      }
    }
  }

  return {
    total: inMemo.length + computed.length + unknown.length,
    inMemo,
    computed,
    unknown,
  };
}

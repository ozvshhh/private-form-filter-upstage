// 브라우저 DOMParser와 @xmldom/xmldom 양쪽에서 동작하도록 최소한의 DOM API만 쓴다.

export const HP_NS = 'http://www.hancom.co.kr/hwpml/2011/paragraph';
export const HC_NS = 'http://www.hancom.co.kr/hwpml/2011/core';

export function parseXml(text: string): Document {
  const P = (globalThis as unknown as { DOMParser: typeof DOMParser }).DOMParser;
  if (!P) throw new Error('DOMParser 없음');
  return new P().parseFromString(text, 'application/xml');
}

export function serializeXml(doc: Document): string {
  const S = (globalThis as unknown as { XMLSerializer: typeof XMLSerializer }).XMLSerializer;
  const out = new S().serializeToString(doc);
  return out.startsWith('<?xml') ? out : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${out}`;
}

export function kids(el: Node, name?: string): Element[] {
  const out: Element[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (!name || n.nodeName === name)) out.push(n as Element);
  }
  return out;
}

export function kid(el: Node, name: string): Element | null {
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && n.nodeName === name) return n as Element;
  }
  return null;
}

/** 이름이 같은 모든 자손 (문서 순서) */
export function descendants(el: Node, name: string): Element[] {
  const out: Element[] = [];
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 1) continue;
      if (c.nodeName === name) out.push(c as Element);
      walk(c);
    }
  };
  walk(el);
  return out;
}

export function intAttr(el: Element | null, name: string, def = 0): number {
  if (!el) return def;
  const v = parseInt(el.getAttribute(name) || '', 10);
  return Number.isFinite(v) ? v : def;
}

/** <hp:t> 안의 글자. 탭은 공백, 줄바꿈은 \n */
export function tText(t: Element): string {
  let s = '';
  for (let n = t.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 3 || n.nodeType === 4) s += (n as Text).data;
    else if (n.nodeType === 1) {
      const nm = n.nodeName;
      if (nm === 'hp:tab') s += ' ';
      else if (nm === 'hp:lineBreak') s += '\n';
      else if (nm === 'hp:fwSpace' || nm === 'hp:nbSpace') s += ' ';
    }
  }
  return s;
}

/** <hp:t>의 내용을 바꾼다. \n은 <hp:lineBreak/> */
export function setTText(t: Element, text: string) {
  while (t.firstChild) t.removeChild(t.firstChild);
  const doc = t.ownerDocument!;
  text.split('\n').forEach((line, i) => {
    if (i > 0) t.appendChild(doc.createElementNS(HP_NS, 'hp:lineBreak'));
    if (line) t.appendChild(doc.createTextNode(line));
  });
}

// HWPX 채우기 (ADR 003 4장). 브라우저 안에서만 실행한다. 채워진 파일은 서버로 보내지 않는다.
import JSZip from 'jszip';
import { CHECK_MARK, fillCheckBox, fillDatePattern, fitFontHeight, formatDateDefault, insertAfterLabel, replaceDatePattern, valueToText } from '../text-fill';
import type { FormField } from '../types';
import { sectionPaths, walkSections } from './model';
import { HC_NS, HP_NS, intAttr, kid, kids, parseXml, serializeXml, setTText, tText } from './xml';

export interface FillImage {
  bytes: Uint8Array;
  ext: 'png' | 'jpg';
  width: number; // px
  height: number;
}

const PX = 75; // 1px(96dpi) = 75 HWPUNIT
const MIN_IMG_H = 2835; // 1cm

class HeaderEditor {
  private charProps: Element | null;
  private paraProps: Element | null;
  private charCache = new Map<string, string>();
  private paraCache = new Map<string, string>();
  constructor(public doc: Document) {
    this.charProps = doc.getElementsByTagName('hh:charProperties')[0] || null;
    this.paraProps = doc.getElementsByTagName('hh:paraProperties')[0] || null;
  }
  private find(list: Element | null, tag: string, id: string): Element | null {
    if (!list) return null;
    for (const el of kids(list, tag)) if (el.getAttribute('id') === id) return el;
    return null;
  }
  private nextId(list: Element, tag: string): number {
    return kids(list, tag).reduce((m, el) => Math.max(m, intAttr(el, 'id', 0)), -1) + 1;
  }
  charInfo(id: string): { height: number; ratio: number } {
    const el = this.find(this.charProps, 'hh:charPr', id);
    return { height: intAttr(el, 'height', 1000), ratio: intAttr(el ? kid(el, 'hh:ratio') : null, 'hangul', 100) };
  }
  /** 글자 크기만 다른 새 글자 모양 (원본 글자 모양은 그대로 둔다) */
  charWithHeight(id: string, height: number): string {
    const k = `${id}:${height}`;
    const hit = this.charCache.get(k);
    if (hit) return hit;
    const src = this.find(this.charProps, 'hh:charPr', id);
    if (!src || !this.charProps) return id;
    const clone = src.cloneNode(true) as Element;
    const nid = String(this.nextId(this.charProps, 'hh:charPr'));
    clone.setAttribute('id', nid);
    clone.setAttribute('height', String(height));
    this.charProps.appendChild(clone);
    this.charProps.setAttribute('itemCnt', String(kids(this.charProps, 'hh:charPr').length));
    this.charCache.set(k, nid);
    return nid;
  }
  /** 가운데 정렬 문단 모양 */
  centered(id: string): string {
    const hit = this.paraCache.get(id);
    if (hit) return hit;
    const src = this.find(this.paraProps, 'hh:paraPr', id);
    if (!src || !this.paraProps) return id;
    const clone = src.cloneNode(true) as Element;
    const nid = String(this.nextId(this.paraProps, 'hh:paraPr'));
    clone.setAttribute('id', nid);
    const align = kid(clone, 'hh:align');
    if (align) align.setAttribute('horizontal', 'CENTER');
    this.paraProps.appendChild(clone);
    this.paraProps.setAttribute('itemCnt', String(kids(this.paraProps, 'hh:paraPr').length));
    this.paraCache.set(id, nid);
    return nid;
  }
}

function dropLineSegs(p: Element) {
  for (const l of kids(p, 'hp:linesegarray')) p.removeChild(l);
}

function paragraphsOf(el: Element): Element[] {
  if (el.nodeName === 'hp:p') return [el];
  const sub = kid(el, 'hp:subList');
  return sub ? kids(sub, 'hp:p') : [];
}

/** 표(hp:tc) 바깥의 첫 hp:p를 찾는다 (셀 내부 문단 제외) */
function findFirstOutOfCellPara(docs: Document[]): Element | null {
  for (const doc of docs) {
    for (const p of kids(doc, 'hp:p')) {
      // 표 셀(hp:tc) 안쪽 문단은 제외
      const tc = p.closest('hp:tc');
      if (tc) continue;
      return p;
    }
  }
  return null;
}

/** 문단 안 글자에 규칙을 적용한다. <hp:t> 하나 안에서 되면 그것만, 아니면 문단 글자를 합쳐서 */
function applyToParagraph(p: Element, fn: (s: string) => string | null): boolean {
  const ts: Element[] = [];
  for (const run of kids(p, 'hp:run')) ts.push(...kids(run, 'hp:t'));
  for (const t of ts) {
    const r = fn(tText(t));
    if (r !== null) {
      setTText(t, r);
      dropLineSegs(p);
      return true;
    }
  }
  if (ts.length > 1) {
    const r = fn(ts.map(tText).join(''));
    if (r !== null) {
      setTText(ts[0], r);
      for (const t of ts.slice(1)) setTText(t, '');
      dropLineSegs(p);
      return true;
    }
  }
  return false;
}

function applyToContainer(el: Element, fn: (s: string) => string | null): boolean {
  for (const p of paragraphsOf(el)) if (applyToParagraph(p, fn)) return true;
  return false;
}

/** 셀의 첫 문단·첫 글자 묶음만 남기고 비운다 */
function clearCell(tc: Element): { p: Element; run: Element } | null {
  const sub = kid(tc, 'hp:subList');
  if (!sub) return null;
  const ps = kids(sub, 'hp:p');
  if (!ps.length) return null;
  const p = ps[0];
  for (const extra of ps.slice(1)) sub.removeChild(extra);
  const runs = kids(p, 'hp:run');
  let run = runs[0];
  if (!run) {
    run = p.ownerDocument!.createElementNS(HP_NS, 'hp:run');
    run.setAttribute('charPrIDRef', '0');
    p.insertBefore(run, p.firstChild);
  }
  for (const r of runs.slice(1)) {
    if (kids(r).every((c) => c.nodeName === 'hp:t')) p.removeChild(r);
    else for (const t of kids(r, 'hp:t')) r.removeChild(t);
  }
  for (const t of kids(run, 'hp:t')) run.removeChild(t);
  dropLineSegs(p);
  return { p, run };
}

function cellInner(tc: Element): { width: number; height: number } {
  const sz = kid(tc, 'hp:cellSz');
  const m = kid(tc, 'hp:cellMargin');
  return {
    width: Math.max(1000, intAttr(sz, 'width') - intAttr(m, 'left', 141) - intAttr(m, 'right', 141)),
    height: Math.max(0, intAttr(sz, 'height') - intAttr(m, 'top', 141) - intAttr(m, 'bottom', 141)),
  };
}

function setCellText(tc: Element, text: string, header: HeaderEditor) {
  const c = clearCell(tc);
  if (!c) return;
  const t = c.run.ownerDocument!.createElementNS(HP_NS, 'hp:t');
  setTText(t, text);
  c.run.appendChild(t);
  // 칸에 맞추기 (D-32): 넘치면 0.5pt씩 줄여 최소 7pt
  const charId = c.run.getAttribute('charPrIDRef') || '0';
  const { height, ratio } = header.charInfo(charId);
  const fit = fitFontHeight(text, cellInner(tc).width, height, ratio);
  if (fit < height) c.run.setAttribute('charPrIDRef', header.charWithHeight(charId, fit));
}

let picSeq = 0;
function picXml(binId: string, org: { w: number; h: number }, cur: { w: number; h: number }): string {
  picSeq += 1;
  const id = 1_900_000_000 + Math.floor(Math.random() * 90_000_000) + picSeq;
  const sx = (cur.w / org.w).toFixed(6);
  const sy = (cur.h / org.h).toFixed(6);
  return (
    `<hp:pic xmlns:hp="${HP_NS}" xmlns:hc="${HC_NS}" id="${id}" zOrder="${1000 + picSeq}" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id + 1}" reverse="0">` +
    `<hp:offset x="0" y="0"/><hp:orgSz width="${org.w}" height="${org.h}"/><hp:curSz width="${cur.w}" height="${cur.h}"/>` +
    `<hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="${Math.round(cur.w / 2)}" centerY="${Math.round(cur.h / 2)}" rotateimage="1"/>` +
    `<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="${sx}" e2="0" e3="0" e4="0" e5="${sy}" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo>` +
    `<hc:img binaryItemIDRef="${binId}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/>` +
    `<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${org.w}" y="0"/><hc:pt2 x="${org.w}" y="${org.h}"/><hc:pt3 x="0" y="${org.h}"/></hp:imgRect>` +
    `<hp:imgClip left="0" right="${org.w}" top="0" bottom="${org.h}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>` +
    `<hp:imgDim dimwidth="${org.w}" dimheight="${org.h}"/><hp:effects/>` +
    `<hp:sz width="${cur.w}" widthRelTo="ABSOLUTE" height="${cur.h}" heightRelTo="ABSOLUTE" protect="0"/>` +
    `<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="0" allowOverlap="1" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>` +
    `<hp:outMargin left="0" right="0" top="0" bottom="0"/></hp:pic>`
  );
}

/** 이미지 크기 계산 (D-32): 비율 유지, 칸 안으로 줄이기만 */
export function fitImage(img: { width: number; height: number }, box: { width: number; height: number }) {
  const org = { w: Math.max(1, Math.round(img.width * PX)), h: Math.max(1, Math.round(img.height * PX)) };
  const s = Math.min(box.width / org.w, box.height / org.h, 1);
  return { org, cur: { w: Math.max(1, Math.round(org.w * s)), h: Math.max(1, Math.round(org.h * s)) } };
}

export async function fillHwpx(
  buf: ArrayBuffer | Uint8Array,
  fields: FormField[],
  getImage: (imageId: string) => Promise<FillImage | null>,
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(buf);
  const paths = await sectionPaths(zip);
  const docs: Document[] = [];
  for (const p of paths) docs.push(parseXml(await zip.file(p)!.async('string')));
  const { index } = walkSections(docs.map((d) => d.documentElement));

  // 페이지 크기 추출 (첫 섹션 기준, HWPUNIT → px)
  let pageWidth = 0, pageHeight = 0;
  for (const doc of docs) {
    const pagePr = doc.getElementsByTagName('hp:pagePr')[0];
    if (pagePr) {
      const w = parseInt(pagePr.getAttribute('width') || '0', 10);
      const h = parseInt(pagePr.getAttribute('height') || '0', 10);
      if (w > 0 && h > 0) {
        pageWidth = w;
        pageHeight = h;
        break;
      }
    }
  }
  const pageWidthPx = pageWidth / PX;
  const pageHeightPx = pageHeight / PX;

  const headerPath = 'Contents/header.xml';
  const headerDoc = zip.file(headerPath) ? parseXml(await zip.file(headerPath)!.async('string')) : null;
  const header = new HeaderEditor(headerDoc || parseXml('<x/>'));
  const hpfPath = 'Contents/content.hpf';
  const hpf = zip.file(hpfPath) ? parseXml(await zip.file(hpfPath)!.async('string')) : null;
  let binCount = 0;

  for (const f of fields) {
    if (f.excluded || !f.value) continue;
    const el = f.target.id
      ? (index.cells.get(f.target.id) || index.paragraphs.get(f.target.id))
      : null;
    let targetEl = el;
    if (!targetEl && f.valueType === 'image') {
      if (f.target.kind === 'page') {
        // 페이지 타겟: 표 바깥의 첫 문단만 사용 (셀 내부 문단·첫 셀 제외)
        targetEl = findFirstOutOfCellPara(docs);
        // 표 바깥 문단이 없으면 index.paragraphs의 첫 문단으로 fallback
        if (!targetEl) {
          const firstPara = index.paragraphs.values().next().value;
          if (firstPara) targetEl = firstPara;
        }
      } else {
        // 셀·문단 타겟: 기존처럼 첫 문단/셀 fallback
        const firstPara = index.paragraphs.values().next().value;
        if (firstPara) targetEl = firstPara;
      }
    }
    if (!targetEl) continue;
    const isCell = targetEl.nodeName === 'hp:tc';
    const v = f.value;

    if (f.valueType === 'image') {
      console.log(`[fillHwpx] image 필드 처리 시작: fieldId=${f.id}, imageId=${v.imageId}, targetEl.nodeName=${targetEl.nodeName}, isCell=${isCell}, imageX=${v.imageX}, imageY=${v.imageY}`);
      if (!v.imageId || !hpf) {
        console.log(`[fillHwpx] image 필드 skip: imageId=${!!v.imageId}, hpf=${!!hpf}`);
        continue;
      }
      // 셀인 경우에만 글자 있는 셀 보호
      if (isCell && /[가-힣A-Za-z0-9]/.test(paragraphsOf(targetEl).map((p) => kids(p, 'hp:run').flatMap((r) => kids(r, 'hp:t')).map(tText).join('')).join(''))) {
        console.log(`[fillHwpx] image 필드 skip: 글자 있는 셀 보호`);
        continue;
      }
      const img = await getImage(v.imageId);
      if (!img) {
        console.log(`[fillHwpx] image 필드 skip: getImage 실패`);
        continue;
      }
      console.log(`[fillHwpx] image 가져오기 성공: width=${img.width}, height=${img.height}, ext=${img.ext}`);
      binCount += 1;
      const binId = `pffimg${binCount}`;
      const href = `BinData/${binId}.${img.ext}`;
      zip.file(href, img.bytes);
      console.log(`[fillHwpx] BinData 추가: href=${href}, bytes.length=${img.bytes.length}`);
      const manifest = hpf.getElementsByTagName('opf:manifest')[0];
      if (manifest) {
        const item = hpf.createElementNS(manifest.namespaceURI, 'opf:item');
        item.setAttribute('id', binId);
        item.setAttribute('href', href);
        item.setAttribute('media-type', img.ext === 'png' ? 'image/png' : 'image/jpeg');
        item.setAttribute('isEmbeded', '1');
        if (manifest.firstChild) {
          manifest.insertBefore(item, manifest.firstChild);
        } else {
          manifest.appendChild(item);
        }
        console.log(`[fillHwpx] manifest item 추가: id=${binId}, href=${href}`);
      } else {
        console.log(`[fillHwpx] manifest 없음, BinData만 추가됨`);
      }
      const isPageTarget = f.target.kind === 'page';
      const inner = isPageTarget ? { width: Infinity, height: Infinity } : cellInner(targetEl);
      console.log(`[fillHwpx] 타겟 내부 크기: inner.width=${inner.width}, inner.height=${inner.height}, isPageTarget=${isPageTarget}`);

      // 원본 크기 (HWPUNIT, 1px = 75 HWPUNIT)
      const orgW = Math.max(1, Math.round(img.width * PX));
      const orgH = Math.max(1, Math.round(img.height * PX));

      let curW: number, curH: number;
      if (v.imageWidth != null && v.imageWidth > 0) {
        // 사용자가 지정한 너비 (px → HWPUNIT), 비율 유지
        curW = Math.max(1, Math.round(v.imageWidth * PX));
        curH = Math.max(1, Math.round(curW * (img.height / img.width)));
        // 셀 너비 초과 시 제한
        if (curW > inner.width) {
          curW = inner.width;
          curH = Math.max(1, Math.round(curW * (img.height / img.width)));
        }
      } else {
        // 기본: 셀 안으로 비율 유지하며 축소 (D-32)
        const boxH = Math.max(inner.height, MIN_IMG_H);
        const s = Math.min(inner.width / orgW, boxH / orgH, 1);
        curW = Math.max(1, Math.round(orgW * s));
        curH = Math.max(1, Math.round(orgH * s));
      }

      const pic = targetEl.ownerDocument!.importNode(parseXml(picXml(binId, { w: orgW, h: orgH }, { w: curW, h: curH })).documentElement, true);

      // 셀 비우기 (셀 타겟일 때만). 페이지 타겟은 문단 그대로 사용.
      const isCellTarget = targetEl.nodeName === 'hp:tc';
      let c: { p: Element; run: Element } | null = null;
      if (isCellTarget) {
        c = clearCell(targetEl);
        if (!c) {
          console.log(`[fillHwpx] clearCell 실패, skip`);
          continue;
        }
        console.log(`[fillHwpx] clearCell 성공`);
      }

      // 플로팅 이미지 배치: 항상 문단 레벨에 추가
      // 위치 조정 ON → PAGE 기준 좌표, OFF → PARA 기준 (셀 위치)
      const paraEl = targetEl.nodeName === 'hp:tc'
        ? (function findPara(node: Node | null): Element | null {
            while (node) {
              if (node.nodeName === 'hp:p') return node as Element;
              node = node.parentNode;
            }
            return null;
          })(targetEl)
        : targetEl;
      console.log(`[fillHwpx] paraEl.nodeName=${paraEl?.nodeName || 'null'}, isPageTarget=${isPageTarget}, isCellTarget=${isCellTarget}`);

      if (!paraEl) {
        console.log(`[fillHwpx] image 필드 skip: paraEl 없음 (문단을 못 찾음)`);
        continue;
      }

      if (paraEl) {
        // 위치 조정 ON이면 좌표 설정
        if (v.imageX != null && v.imageY != null) {
          let xHwp = Math.round(v.imageX * PX);
          let yHwp = Math.round(v.imageY * PX);
          // 페이지 크기 내로 제한
          if (pageWidth > 0) xHwp = Math.max(0, Math.min(pageWidth, xHwp));
          if (pageHeight > 0) yHwp = Math.max(0, Math.min(pageHeight, yHwp));
          // hp:pos 요소 찾기
          const posElements = pic.getElementsByTagName('hp:pos');
          const pos = posElements.length > 0 ? posElements[0] as Element : undefined;
          if (pos) {
            if (isPageTarget) {
              // 페이지 기준: 페이지 왼쪽 상단 기준 절대 좌표
              pos.setAttribute('vertRelTo', 'PAGE');
              pos.setAttribute('horzRelTo', 'PAGE');
              pos.setAttribute('vertOffset', String(yHwp));
              pos.setAttribute('horzOffset', String(xHwp));
            } else {
              // 셀/문단 기준: 기존 방식
              pos.setAttribute('vertRelTo', 'PARA');
              pos.setAttribute('horzRelTo', 'PARA');
              pos.setAttribute('vertOffset', String(yHwp));
              pos.setAttribute('horzOffset', String(xHwp));
            }
            console.log(`[fillHwpx] hp:pos 설정 완료 (kind=${isPageTarget ? 'page' : 'cell'}): vertOffset=${yHwp}, horzOffset=${xHwp}`);
          } else {
            console.log(`[fillHwpx] hp:pos 요소 없음, 위치 설정 skip`);
          }
        }
        // PARA 기준 (기본): picXml에서 생성된 값 유지 (vertRelTo=PARA, vertOffset=0 등)

        // 문단에 run 추가 후 이미지 배치
        const paraRuns = paraEl.getElementsByTagName('hp:run');
        const targetRun = paraRuns.length > 0 ? paraRuns[0] as Element : paraEl;
        const run = targetRun.nodeName === 'hp:run' ? targetRun : paraEl.ownerDocument!.createElementNS(HP_NS, 'hp:run');
        if (!paraEl.contains(run)) {
          paraEl.insertBefore(run, paraEl.firstChild);
        }
        run.appendChild(pic);
        console.log(`[fillHwpx] pic 요소 문단(hp:p)에 추가 완료`);
        // 셀 문단 가운데정렬 적용 (페이지 타겟 제외)
        if (!isPageTarget) {
          paraEl.setAttribute('paraPrIDRef', header.centered(paraEl.getAttribute('paraPrIDRef') || '0'));
        }
      }

      continue;
    }

    if (f.valueType === 'check') {
      if (!v.checked) continue;
      const label = f.target.labelText;
      if (applyToContainer(targetEl, (s) => fillCheckBox(s, label))) continue;
      if (f.target.kind === 'cell') setCellText(targetEl, CHECK_MARK, header);
      else applyToContainer(targetEl, (s) => insertAfterLabel(s, label || '', CHECK_MARK));
      continue;
    }

    const text = valueToText(f.valueType, v);
    if (!text) continue;
    if (f.target.kind === 'date-pattern') {
      const ok = applyToContainer(targetEl, (s) => (v.date ? fillDatePattern(s, v.date) : replaceDatePattern(s, text)));
      if (!ok && isCell) setCellText(targetEl, v.date ? formatDateDefault(v.date) : text, header);
    } else if (f.target.kind === 'cell') {
      if (isCell) {
        if (f.target.labelText) {
          if (!applyToContainer(targetEl, (s) => insertAfterLabel(s, f.target.labelText!, text))) {
            setCellText(targetEl, text, header);
          }
        } else {
          setCellText(targetEl, text, header);
        }
      }
    } else {
      applyToContainer(targetEl, (s) => insertAfterLabel(s, f.target.labelText || '', text));
    }
  }

  docs.forEach((d, i) => zip.file(paths[i], serializeXml(d)));
  if (headerDoc) zip.file(headerPath, serializeXml(headerDoc));
  if (hpf) zip.file(hpfPath, serializeXml(hpf));
  // mimetype은 압축하지 않고 맨 앞에 둔다
  const mime = zip.file('mimetype');
  if (mime) zip.file('mimetype', await mime.async('string'), { compression: 'STORE' });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/hwp+zip' });
}

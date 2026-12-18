/**
 * slideMotion.js — the Presentation Maker's animations, added to the slides pptxgenjs writes
 * (it has no animation support):
 *   "fade"    every slide fades in (a slide transition);
 *   "bullets" also each bullet fades in on a click, one by one (PowerPoint's "Fade" entrance, by paragraph);
 *   "none"    no motion.
 * Plain OOXML (PresentationML <p:transition> and <p:timing>), so PowerPoint, Google Slides and
 * LibreOffice all play it.
 */

import { interop } from './shared.js';

export const ANIMATIONS = ['fade', 'bullets', 'none'];
const TRANSITION = '<p:transition spd="med"><p:fade/></p:transition>';

/** Each bulleted text box of a slide: { id, paragraphs }. */
export function bulletShapes(xml) {
  return (String(xml).match(/<p:sp>[\s\S]*?<\/p:sp>/g) || [])
    .filter((sp) => sp.includes('<a:buChar'))
    .map((sp) => ({ id: Number((sp.match(/<p:cNvPr id="(\d+)"/) || [])[1]), paragraphs: (sp.match(/<a:p>/g) || []).length }))
    .filter((s) => s.id && s.paragraphs);
}

/** The click-by-click build of the bullets: one click per paragraph, in order. */
export function bulletTiming(shapes) {
  if (!shapes.length) return '';
  let id = 2;
  const target = (spid, i) => `<p:tgtEl><p:spTgt spid="${spid}"><p:txEl><p:pRg st="${i}" end="${i}"/></p:txEl></p:spTgt></p:tgtEl>`;
  const clicks = shapes.flatMap((s) => Array.from({ length: s.paragraphs }, (_, i) => {
    const [a, b, c, d, e] = [++id, ++id, ++id, ++id, ++id];
    return `<p:par><p:cTn id="${a}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>`
      + `<p:par><p:cTn id="${b}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>`
      + `<p:par><p:cTn id="${c}" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>`
      + `<p:set><p:cBhvr><p:cTn id="${d}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>${target(s.id, i)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>`
      + `<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="${e}" dur="500"/>${target(s.id, i)}</p:cBhvr></p:animEffect>`
      + '</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>';
  }));
  return '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>'
    + '<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>'
    + clicks.join('')
    + '</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>'
    + '<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>'
    + '</p:childTnLst></p:cTn></p:par></p:tnLst>'
    + `<p:bldLst>${shapes.map((s) => `<p:bldP spid="${s.id}" grpId="0" build="p"/>`).join('')}</p:bldLst></p:timing>`;
}

/** One slide's XML with its motion (transition, then timing: their order in <p:sld>). */
export function withMotion(xml, animation = 'fade') {
  if (animation === 'none' || !ANIMATIONS.includes(animation) || /<p:transition[\s>]/.test(xml)) return xml;
  const motion = TRANSITION + (animation === 'bullets' ? bulletTiming(bulletShapes(xml)) : '');
  return xml.includes('</p:clrMapOvr>') ? xml.replace('</p:clrMapOvr>', `</p:clrMapOvr>${motion}`) : xml.replace('</p:sld>', `${motion}</p:sld>`);
}

/** A whole .pptx (bytes) with motion on every slide. */
export async function addMotion(bytes, animation = 'fade') {
  if (animation === 'none' || !ANIMATIONS.includes(animation)) return bytes;
  const JSZip = interop(await import('jszip'));
  const zip = await JSZip.loadAsync(bytes);
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    zip.file(name, withMotion(await zip.file(name).async('string'), animation));
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

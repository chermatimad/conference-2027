// تحديث محتوى Sanity الحي وفق ملفي Call for Papers المعتمدين.
// التشغيل (من مجلد studio):  npx sanity exec scripts/apply-call-for-papers.mjs --with-user-token
// لا يحذف اللجان ولا يمس الصور؛ يطابق الأعضاء بالاسم ويضيف الجدد، ويعرض ما لم يُطابَق.
import {getCliClient} from 'sanity/cli'
import {buildDocs, trackDocs, dateDocs, committeeList} from './content-2027.mjs'

const c = getCliClient({apiVersion: '2024-01-01'})
const norm = (s = '') => s.replace(/[ً-ٰٟ]/g, '').replace(/الأستاذ الدكتور|أ\.د\.|أ\. ?د|د\.|أ\.|الدكتور|الأستاذ|الدكتورة/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim()

async function upsert(doc) {
  const {_id, _type, patch, ...rest} = doc
  const fields = patch || rest
  await c.createIfNotExists({_id, _type})
  await c.patch(_id).set(fields).commit()
  console.log('✔', _type, _id)
}

for (const d of buildDocs()) await upsert(d)
// أزل ملفات PDF القديمة المرفوعة في Studio ليعتمد الموقع الملفين الرسميين المحليين (assets/docs/call-for-papers-*.pdf)
await c.patch('siteSettings').unset(['callPdfAr', 'callPdfEn']).commit()
console.log('✔ removed old call-for-papers PDFs from siteSettings')

// المحاور والتواريخ: استبدال كامل
for (const [type, docs] of [['track', trackDocs()], ['importantDate', dateDocs()]]) {
  const old = await c.fetch('*[_type==$t]{_id}', {t: type})
  const keep = new Set(docs.map((d) => d._id))
  for (const o of old) if (!keep.has(o._id.replace('drafts.', ''))) { await c.delete(o._id); console.log('🗑', type, o._id) }
  for (const d of docs) await upsert(d)
}

// اللجان
// أسماء مختصرة تعني الشخص نفسه: تُدمج في بطاقة واحدة بالاسم الرسمي الكامل (وتُنقل الصورة إن وُجدت)
const ALIASES = {[norm('د. أميمة حورية ملاك بطوش')]: [norm('د. أميمة بطوش'), norm('أميمة بطوش')]}
const existing = await c.fetch('*[_type=="committee" && !(_id in path("drafts.**"))]{_id,name_ar,committeeType,image}')
const used = new Set()
for (const m of committeeList()) {
  const key = norm(m.name_ar), names = [key, ...(ALIASES[key] || [])]
  const cands = existing.filter((e) => !used.has(e._id) && names.includes(norm(e.name_ar)))
    .sort((x, y) => (norm(y.name_ar) === key) - (norm(x.name_ar) === key) || !!y.image - !!x.image)
  if (cands.length) {
    const [keep, ...dups] = cands; used.add(keep._id)
    const img = keep.image || dups.find((d) => d.image)?.image
    await c.patch(keep._id).set({...m, ...(img ? {image: img} : {})}).commit(); console.log('≈ updated', m.name_ar)
    for (const d of dups) { used.add(d._id); await c.delete(d._id).catch(() => {}); await c.delete('drafts.' + d._id).catch(() => {}); console.log('🗑 duplicate merged:', d.name_ar) }
  } else { await c.create({_type: 'committee', ...m}); console.log('+ created', m.name_ar) }
}
const extras = existing.filter((e) => !used.has(e._id))
if (extras.length) { console.log('\n⚠ أعضاء في Sanity غير واردين في الملفات المعتمدة (لم يُحذفوا، احذفهم من Studio إن لزم):'); extras.forEach((e) => console.log('  -', e._id, e.committeeType, e.name_ar)) }
console.log('\nتم.')

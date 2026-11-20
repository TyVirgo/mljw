const fs = require('fs');
const JSZip = require('jszip');

async function main() {
  const templatePath =
    'c:\\Users\\admin\\Desktop\\厦大马来分校本科教务系统产品需求文档-学籍管理模块-V2.0-0701.docx';
  const buf = fs.readFileSync(templatePath);
  const zip = await JSZip.loadAsync(buf);
  const xml = await zip.file('word/document.xml').async('string');

  const paras = [];
  const re = /<w:p[\s>][\s\S]*?<\/w:p>/g;
  let m;
  while ((m = re.exec(xml))) {
    const p = m[0];
    const styleMatch = p.match(/<w:pStyle[^>]*w:val="([^"]+)"/);
    const style = styleMatch ? styleMatch[1] : '';
    const texts = [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((x) => x[1]);
    const line = texts
      .join('')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim();
    if (line) paras.push({ style, line });
  }

  const out = [];
  out.push('PARAS ' + paras.length);
  paras.forEach((p, i) => {
    out.push(String(i).padStart(4) + ' [' + p.style + '] ' + p.line.slice(0, 200));
  });

  const outPath = 'd:\\project_list\\ly\\mljw\\ly-cea-pjxt-jcsj-ui\\.tmp-template-paras.txt';
  fs.writeFileSync(outPath, out.join('\n'), 'utf8');
  console.log('WROTE', outPath, 'lines', out.length);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

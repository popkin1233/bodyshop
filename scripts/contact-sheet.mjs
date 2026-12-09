import sharp from 'sharp'; import fs from 'fs'; import path from 'path';
const dir=process.argv[2], out=process.argv[3];
const files=fs.readdirSync(dir).filter(f=>f.endsWith('.jpg')&&fs.statSync(path.join(dir,f)).size>1000).sort();
const W=300,H=220,cols=5,rows=Math.ceil(files.length/cols);
const comps=[];
for(let i=0;i<files.length;i++){
 const img=await sharp(path.join(dir,files[i])).resize(W,H-20,{fit:'contain',background:'#222'}).toBuffer();
 const label=Buffer.from(`<svg width="${W}" height="20"><rect width="100%" height="100%" fill="#000"/><text x="4" y="15" font-size="14" fill="#fff" font-family="Arial">${files[i]}</text></svg>`);
 comps.push({input:img,left:(i%cols)*W,top:Math.floor(i/cols)*H},{input:label,left:(i%cols)*W,top:Math.floor(i/cols)*H+H-20});
}
await sharp({create:{width:W*cols,height:H*rows,channels:3,background:'#111'}}).composite(comps).jpeg().toFile(out);
console.log(files.length);

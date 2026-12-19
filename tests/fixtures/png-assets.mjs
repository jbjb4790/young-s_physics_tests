import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

const bytes=file=>fs.readFileSync(new URL('../../'+file, import.meta.url));

// Decode the actual PNG pixels using Node's built-ins; no browser, service or student data.
function decodePNG(file){
 const b=bytes(file);assert.deepEqual(b.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));
 let width,height,depth,type,interlace,palette;const idat=[];
 for(let off=8;off<b.length;){const length=b.readUInt32BE(off),kind=b.toString('ascii',off+4,off+8),data=b.subarray(off+8,off+8+length);
  if(kind==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);depth=data[8];type=data[9];interlace=data[12];}
  if(kind==='PLTE')palette=data;if(kind==='IDAT')idat.push(data);off+=12+length;
 }
 assert.equal(depth,8,'rendered assets must retain 8-bit pixels');assert.equal(interlace,0);
 const channels={0:1,2:3,3:1,4:2,6:4}[type];assert.ok(channels,'supported PNG color type');
 const raw=zlib.inflateSync(Buffer.concat(idat)),stride=width*channels,decoded=Buffer.alloc(stride*height),rgb=Buffer.alloc(width*height*3);
 assert.equal(raw.length,(stride+1)*height);
 const paeth=(a,b,c)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
 for(let y=0;y<height;y++){const filter=raw[y*(stride+1)];assert.ok(filter<=4);
  for(let x=0;x<stride;x++){const index=y*stride+x,a=x>=channels?decoded[index-channels]:0,up=y?decoded[index-stride]:0,upperLeft=y&&x>=channels?decoded[index-stride-channels]:0;
   const adjustment=filter===0?0:filter===1?a:filter===2?up:filter===3?Math.floor((a+up)/2):paeth(a,up,upperLeft);
   decoded[index]=(raw[y*(stride+1)+1+x]+adjustment)&255;
  }
  for(let x=0;x<width;x++){const src=y*stride+x*channels,dst=(y*width+x)*3;
   if(type===2||type===6){decoded.copy(rgb,dst,src,src+3);}else if(type===3){assert.ok(palette);palette.copy(rgb,dst,decoded[src]*3,decoded[src]*3+3);}else{rgb[dst]=rgb[dst+1]=rgb[dst+2]=decoded[src];}
   if(type===4||type===6)assert.equal(decoded[src+channels-1],255,'source crops must be opaque');
  }
 }
 return {width,height,rgb};
}
const pngCache=new Map();
function png(relative){if(!pngCache.has(relative))pngCache.set(relative,decodePNG('site/'+relative));return pngCache.get(relative);}
function pixelCrop(img,[x,y,w,h]){assert.ok([x,y,w,h].every(Number.isInteger));assert.ok(x>=0&&y>=0&&w>0&&h>0&&x+w<=img.width&&y+h<=img.height);const out=Buffer.alloc(w*h*3);for(let row=0;row<h;row++)img.rgb.copy(out,row*w*3,((y+row)*img.width+x)*3,((y+row)*img.width+x+w)*3);return out;}

export {png, pixelCrop};

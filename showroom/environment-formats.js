// Read the data window before EXRLoader allocates the decoded pixels.
export function validateEXR(bytes,maxWidth=8192,maxHeight=4096){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(view.byteLength<9||view.getUint32(0,true)!==20000630)throw Error("OpenEXR 파일 형식을 확인하세요.");
  const version=view.getUint32(4,true);
  if((version&255)!==2||(version&~0x6ff)!==0)throw Error("단일 이미지 OpenEXR만 지원합니다. Deep 및 Multipart EXR은 사용할 수 없습니다.");
  let offset=8,dimensions;
  const name=()=>{
    const end=bytes.indexOf(0,offset);
    if(end===-1||end-offset>255)throw Error("OpenEXR 헤더가 올바르지 않습니다.");
    const value=String.fromCharCode(...bytes.subarray(offset,end));
    offset=end+1;
    return value;
  };
  for(let attribute=name();attribute;attribute=name()){
    const type=name();
    if(offset+4>view.byteLength)throw Error("OpenEXR 헤더가 올바르지 않습니다.");
    const size=view.getUint32(offset,true);
    offset+=4;
    if(size>view.byteLength-offset)throw Error("OpenEXR 헤더가 올바르지 않습니다.");
    if(attribute==="dataWindow"&&type==="box2i"&&size===16){
      const width=view.getInt32(offset+8,true)-view.getInt32(offset,true)+1;
      const height=view.getInt32(offset+12,true)-view.getInt32(offset+4,true)+1;
      if(width<1||height<1||width>maxWidth||height>maxHeight)throw Error("OpenEXR 크기는 최대 "+maxWidth+"×"+maxHeight+"입니다.");
      dimensions={width,height};
    }
    offset+=size;
  }
  if(!dimensions)throw Error("OpenEXR 이미지 크기를 찾을 수 없습니다.");
  return dimensions;
}

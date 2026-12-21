import type { CameraCapture } from "./boardAssetCatalog";

export type CameraPoint = CameraCapture["point"];
export type CameraBox = CameraCapture["box"];

// 重存定位图会产生新文件，判断取景变化时只比较原图和实际拍摄参数。
export function sameCameraView(a: CameraCapture, b?: CameraCapture) {
  if (!b || a.source !== b.source || (a.direction?.lens ?? a.lens) !== (b.direction?.lens ?? b.lens)) return false;
  return (["point", "target", "box"] as const).every(key =>
    a[key].every((v, i) => Math.abs(v - b[key][i]!) < 1e-7)) && JSON.stringify(a.direction) === JSON.stringify(b.direction);
}

export function clampFrameValue(value:number,min=0,max=1) {
  return Math.max(min,Math.min(max,value));
}

export function usableCameraAim(point:CameraPoint,target?:CameraPoint) {
  return !!target && Math.hypot(target[0]-point[0],target[1]-point[1])>=.015;
}

export function moveCameraFraming(point:CameraPoint,target:CameraPoint|undefined,delta:CameraPoint,box?:CameraBox) {
  const dx=clampFrameValue(delta[0],-Math.min(point[0]-.02,target?.[0] ?? 1),Math.min(.98-point[0],1-(target?.[0] ?? 0)));
  const dy=clampFrameValue(delta[1],-Math.min(point[1]-.02,target?.[1] ?? 1),Math.min(.98-point[1],1-(target?.[1] ?? 0)));
  const nextPoint:CameraPoint=[point[0]+dx,point[1]+dy];
  const nextTarget:CameraPoint|undefined=target ? [target[0]+dx,target[1]+dy] : undefined;
  const nextBox:CameraBox|undefined=box && [
    clampFrameValue(box[0]+dx,0,1-box[2]),clampFrameValue(box[1]+dy,0,1-box[3]),box[2],box[3],
  ];
  return {point:nextPoint,target:nextTarget,...(nextBox && {box:nextBox})};
}

export function cameraFrustum(point:CameraPoint,target:CameraPoint,lens:number,aspect:number):[CameraPoint,CameraPoint,CameraPoint] {
  const dx=(target[0]-point[0])*aspect,dy=target[1]-point[1];
  const spread=18/lens;
  return [point,[target[0]-dy*spread/aspect,target[1]+dx*spread],[target[0]+dy*spread/aspect,target[1]-dx*spread]];
}

export function cameraRectangle(first:CameraPoint,second:CameraPoint):CameraBox {
  return [Math.min(first[0],second[0]),Math.min(first[1],second[1]),Math.abs(first[0]-second[0]),Math.abs(first[1]-second[1])];
}

export function cameraBoxContains([x,y,width,height]:CameraBox,[tx,ty]:CameraPoint) {
  const tolerance=1e-9;
  return tx>=x-tolerance && tx<=x+width+tolerance && ty>=y-tolerance && ty<=y+height+tolerance;
}

export function restoredManualCameraBox(capture:CameraCapture|undefined,aspect:number):CameraBox|undefined {
  if (!capture || capture.boxMode==="auto") return;
  // 旧稿没有范围模式。用原焦段和总览图的真实宽高比复算，四个坐标都吻合才恢复为自动。
  if (!capture.boxMode && usableCameraAim(capture.point,capture.target)) {
    const lens=capture.direction?.lens ?? capture.lens;
    const automatic=automaticCameraBox(cameraFrustum(capture.point,capture.target,lens,aspect));
    if (capture.box.every((n,i)=>Math.abs(n-automatic[i]!)<1e-7)) return;
  }
  return [...capture.box];
}

export function automaticCameraBox(points:CameraPoint[]):CameraBox {
  const xs=points.map(([x])=>x),ys=points.map(([,y])=>y);
  const left=clampFrameValue(Math.min(...xs)-.03),right=clampFrameValue(Math.max(...xs)+.03);
  const top=clampFrameValue(Math.min(...ys)-.03),bottom=clampFrameValue(Math.max(...ys)+.03);
  const width=Math.max(.12,right-left),height=Math.max(.12,bottom-top);
  return [clampFrameValue((left+right-width)/2,0,1-width),clampFrameValue((top+bottom-height)/2,0,1-height),width,height];
}

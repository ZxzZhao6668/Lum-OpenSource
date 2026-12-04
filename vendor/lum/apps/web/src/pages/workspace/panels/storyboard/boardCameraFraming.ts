import type { CameraCapture } from "./boardAssetCatalog";

export type CameraPoint = CameraCapture["point"];
export type CameraBox = CameraCapture["box"];

export function clampFrameValue(value:number,min=0,max=1) {
  return Math.max(min,Math.min(max,value));
}

export function usableCameraAim(point:CameraPoint,target?:CameraPoint) {
  return !!target && Math.hypot(target[0]-point[0],target[1]-point[1])>=.015;
}

export function moveCameraFraming(point:CameraPoint,target:CameraPoint|undefined,delta:CameraPoint) {
  const dx=clampFrameValue(delta[0],-Math.min(point[0]-.02,target?.[0] ?? 1),Math.min(.98-point[0],1-(target?.[0] ?? 0)));
  const dy=clampFrameValue(delta[1],-Math.min(point[1]-.02,target?.[1] ?? 1),Math.min(.98-point[1],1-(target?.[1] ?? 0)));
  const nextPoint:CameraPoint=[point[0]+dx,point[1]+dy];
  const nextTarget:CameraPoint|undefined=target ? [target[0]+dx,target[1]+dy] : undefined;
  return {point:nextPoint,target:nextTarget};
}

export function cameraFrustum(point:CameraPoint,target:CameraPoint,lens:number,aspect:number):[CameraPoint,CameraPoint,CameraPoint] {
  const dx=(target[0]-point[0])*aspect,dy=target[1]-point[1];
  const spread=18/lens;
  return [point,[target[0]-dy*spread/aspect,target[1]+dx*spread],[target[0]+dy*spread/aspect,target[1]-dx*spread]];
}

export function cameraRectangle(first:CameraPoint,second:CameraPoint):CameraBox {
  return [Math.min(first[0],second[0]),Math.min(first[1],second[1]),Math.abs(first[0]-second[0]),Math.abs(first[1]-second[1])];
}

export function automaticCameraBox(points:CameraPoint[]):CameraBox {
  const xs=points.map(([x])=>x),ys=points.map(([,y])=>y);
  const left=clampFrameValue(Math.min(...xs)-.03),right=clampFrameValue(Math.max(...xs)+.03);
  const top=clampFrameValue(Math.min(...ys)-.03),bottom=clampFrameValue(Math.max(...ys)+.03);
  const width=Math.max(.12,right-left),height=Math.max(.12,bottom-top);
  return [clampFrameValue((left+right-width)/2,0,1-width),clampFrameValue((top+bottom-height)/2,0,1-height),width,height];
}

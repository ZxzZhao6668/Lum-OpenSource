import { z } from "@lum/nodes-scaffold/runtime";
import { overrideInstanceId, type PrevisSnapshot } from "./previs";

const side = z.number().int().min(64).max(3840).multipleOf(2);
const castSchema = z.object({
  id: z.string().min(1).max(100),
  reference: z.object({
    id: z.string().min(1).max(256), name: z.string().min(1).max(500),
    path: z.string().max(600), mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  }).optional(),
  rig: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  fileName: z.string().max(255).optional(),
});
export type StageCast = z.infer<typeof castSchema>;
export const stageOutputSchema = z.object({
  profile: z.enum(["basic", "detail", "cinema"]),
  engine: z.enum(["eevee", "cycles"]),
  atmosphere: z.enum(["none", "mist", "dust", "both"]),
  wind: z.number().min(0).max(1),
  aperture: z.union([z.literal(0), z.number().min(1.4).max(16)]),
  shutter: z.number().min(0).max(1),
  width: side, height: side, fps: z.number().int().min(1).max(60),
  cast: z.array(castSchema).max(200),
});
export type StageOutput = z.infer<typeof stageOutputSchema>;
export function loadStageOutput(input: unknown): StageOutput {
  return stageOutputSchema.safeParse(input).data ?? {
    profile: "basic", engine: "eevee", wind: .3, aperture: 0, shutter: .4,
    atmosphere: "none", width: 1280, height: 720, fps: 24, cast: [],
  };
}
export function stageDirection(settings: StageOutput, snapshot: PrevisSnapshot) {
  const { profile, engine, wind, aperture, shutter, atmosphere, cast } = settings;
  if (profile === "basic") return;
  const bindings = new Map(cast.map(entry => [entry.id, entry]));
  const actors = snapshot.scene.objectList.filter(item => item.objType === "mannequin").flatMap(item => {
    const id = item.threeJsonId;
    const actor = bindings.get(id);
    if (!actor) return [];
    const ids = [id, ...(snapshot.state.shotOverrides ?? [])
      .filter(row => row.object.threeJsonId === id && snapshot.state.shots.some(shot => shot.id === row.shotId))
      .map(row => overrideInstanceId(row.shotId, id))];
    return ids.map(key => ({ id: key, rig: actor.rig, asset: actor.reference?.id, label: actor.reference?.name.slice(0, 120) }));
  });
  return { profile, engine: profile === "cinema" ? engine : "eevee", wind, aperture, shutter, atmosphere, actors };
}
export function fitsOutput(width: number, height: number, basic: boolean) {
  const max = basic ? 1920 : 3840;
  return [width, height].every(value => Number.isInteger(value) && value >= 64 && value <= max && value % 2 === 0) &&
    width * height <= (basic ? 2073600 : 8294400);
}

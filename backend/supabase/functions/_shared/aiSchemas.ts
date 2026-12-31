import { z } from 'zod';
import { pointSchema } from './mapSchema.ts';

export const AI_FEATURES = ['worldbuilding', 'names', 'character', 'plot', 'map_plan', 'map_image'] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export const CONTEXT_TYPES = ['character', 'world_entry', 'scene', 'chapter', 'plot_point'] as const;
export type ContextType = (typeof CONTEXT_TYPES)[number];

export const aiRequestSchema = z.object({
  feature: z.enum(AI_FEATURES),
  projectId: z.string().uuid(),
  idempotencyKey: z.string().uuid(),
  prompt: z.string().trim().min(1, 'Describe what you would like.').max(4000),
  context: z.array(z.object({ type: z.enum(CONTEXT_TYPES), id: z.string().uuid() })).max(20),
  consent: z.literal(true, { message: 'Consent is required before content is sent to the AI provider.' }),
});
export type AiRequest = z.infer<typeof aiRequestSchema>;

const short = z.string().trim().min(1).max(200);
const long = z.string().trim().max(2000);

const path = z.array(pointSchema).min(2).max(200);
export const mapPlanSchema = z.object({
  title: short,
  regions: z.array(z.object({ name: short, terrain: z.string().max(80).default(''), points: z.array(pointSchema).min(3).max(200) })).max(30).default([]),
  waterways: z.array(z.object({ name: short, points: path })).max(30).default([]),
  routes: z.array(z.object({ name: short, points: path })).max(30).default([]),
  settlements: z.array(z.object({ name: short, kind: z.string().max(60).default(''), x: z.number().min(0).max(1), y: z.number().min(0).max(1) })).max(80).default([]),
  landmarks: z.array(z.object({ name: short, x: z.number().min(0).max(1), y: z.number().min(0).max(1) })).max(80).default([]),
}).superRefine((plan, ctx) => {
  const names = [...plan.regions, ...plan.settlements, ...plan.landmarks].map((item) => item.name.toLowerCase());
  if (new Set(names).size !== names.length) ctx.addIssue({ code: 'custom', message: 'Place names must be unique.' });
  if (!plan.regions.length && !plan.settlements.length && !plan.landmarks.length) ctx.addIssue({ code: 'custom', message: 'The plan is empty.' });
});
export type MapPlan = z.infer<typeof mapPlanSchema>;

export const outputSchemas = {
  worldbuilding: z.object({ suggestions: z.array(z.object({ title: short, category: z.string().max(80).default(''), summary: long, details: z.string().max(4000).default(''), assumptions: z.array(long).max(10).default([]) })).min(1).max(8) }),
  names: z.object({ names: z.array(z.object({ name: short, note: long.default('') })).min(1).max(30) }),
  character: z.object({ prompts: z.array(z.object({ area: z.enum(['motivation', 'contradiction', 'voice', 'arc']), question: long, suggestion: long })).min(1).max(12) }),
  plot: z.object({ ideas: z.array(z.object({ kind: z.enum(['conflict', 'twist', 'clue', 'alternative']), title: short, description: long })).min(1).max(10) }),
  map_plan: mapPlanSchema,
} as const;

export type AiOutput = {
  worldbuilding: z.infer<(typeof outputSchemas)['worldbuilding']>;
  names: z.infer<(typeof outputSchemas)['names']>;
  character: z.infer<(typeof outputSchemas)['character']>;
  plot: z.infer<(typeof outputSchemas)['plot']>;
  map_plan: MapPlan;
  map_image: { assetId: string };
};

export type AiResponse<F extends AiFeature = AiFeature> = {
  jobId: string;
  feature: F;
  output: AiOutput[F];
  provenance: { provider: string; model: string; promptVersion: string; generatedAt: string; context: { type: ContextType; name: string }[] };
};

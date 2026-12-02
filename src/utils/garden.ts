import type { GardenAction, TreeType } from '../types/garden.ts'
export const growthStages = [
  { name: '初生', min: 0, max: 10, note: '一枚嫩芽，慢慢长大' },
  { name: '幼苗', min: 11, max: 25, note: '伸展枝条，长出新叶' },
  { name: '小树', min: 26, max: 45, note: '枝干舒展，树冠初成' },
  { name: '成长', min: 46, max: 65, note: '向着光，继续生长' },
  { name: '茂盛', min: 66, max: 85, note: '枝叶相拥，绿荫渐浓' },
  { name: '繁盛', min: 86, max: 100, note: '每一片叶，都藏着心意' },
] as const
export function growthStage(score: number) {
  return growthStages.find((stage) => score <= stage.max) || growthStages[5]
}
export function treeName(type: TreeType) {
  return type === 'heart' ? '心动树' : '小情绪树'
}
export function actionName(action: GardenAction) {
  return { water: '浇水', leaf: '落叶', rain: '下雨', sun: '放晴' }[action]
}
export function actionDelta(action: GardenAction): 1 | -1 {
  return action === 'water' || action === 'rain' ? 1 : -1
}
export function actionAllowed(type: TreeType, action: GardenAction) {
  return type === 'heart' ? ['water', 'leaf'].includes(action) : ['rain', 'sun'].includes(action)
}
export function gardenTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value))
}

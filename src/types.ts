export type Profile = { id: string; nickname: string }
export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export const MEALS: [Meal, string, string][] = [
  ['breakfast', '아침', '☀️'], ['lunch', '점심', '🌤️'], ['dinner', '저녁', '🌙'], ['snack', '간식', '🍰'],
]

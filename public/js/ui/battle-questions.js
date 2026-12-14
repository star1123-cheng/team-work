import { PLAYER_QUESTION_ID_PATTERN } from '../battle-rules.js';
import { normalizeSkillGrade } from './skill-card.js';

export function getBattleQuestions(questions) {
  if (!Array.isArray(questions)) return [];
  const available = new Map();
  for (const question of questions) {
    const { questionId, text, difficulty } = question ?? {};
    if (typeof questionId !== 'string' || questionId !== questionId.trim() ||
      !PLAYER_QUESTION_ID_PATTERN.test(questionId) || available.has(questionId) ||
      typeof text !== 'string' || !text.trim() ||
      ![1, 2, 3, '1', '2', '3'].includes(difficulty)) continue;

    available.set(questionId, { ...question, grade: normalizeSkillGrade(question.grade) });
  }
  return [...available.values()];
}

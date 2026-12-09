export type QuestionType = 'MCQ' | 'MSQ' | 'NAT';

export type QuestionSource = 'VERIFIED_PYQ' | 'APNANIL_AI';

export type MistakeCategory = 'Conceptual' | 'Calculation' | 'Guessing';

export interface Question {
  id: string;
  type: QuestionType;
  subject: string;
  topic: string;
  marks: 1 | 2;
  question: string;
  options?: string[];
  correctAnswer: string | string[];
  natRange?: { min: number; max: number };
  explanation: string;
  wrongOptionReasons: string | Record<string, string>;
  gateTrap: string;
  shortcutFormula: string;
  mermaidCode?: string;
  source: QuestionSource;
  year?: number;
  paperSet?: string;
  questionNumber?: string;
  bookmarked?: boolean;
  createdAt?: string;
}

export type MasteryStage =
  | 'Not Started'
  | 'Fundamentals'
  | 'Theory'
  | 'Examples'
  | 'PYQs'
  | 'Advanced'
  | 'Revision'
  | 'Mastered';

export const MASTERY_STAGES: MasteryStage[] = [
  'Not Started',
  'Fundamentals',
  'Theory',
  'Examples',
  'PYQs',
  'Advanced',
  'Revision',
  'Mastered',
];

export type TestMode =
  | 'Full Mock 65Q'
  | 'Subject Test 25Q'
  | 'Topic Drill 15Q'
  | 'Verified PYQ Test'
  | 'Saved Bank Revision'
  | 'Wrong-Only Retake';

export interface TestConfig {
  mode: TestMode;
  title: string;
  subject: string;
  topic: string;
  questionCount: number;
  questionMix: QuestionType[];
  durationMinutes: number;
  pyqYear?: number | 'ALL';
}

export interface TestAttempt {
  id: string;
  title: string;
  mode: TestMode;
  subject: string;
  topic?: string;
  status: 'in_progress' | 'completed';
  score: number;
  maxScore: number;
  accuracy: number;
  correctCount: number;
  attemptedCount: number;
  totalQuestions: number;
  timeTakenSec: number;
  dayNumber: number;
  questions: Question[];
  answers: Record<string, string | string[]>;
  questionTimes: Record<string, number>;
  markedForReview: string[];
  mistakeTags: Record<string, MistakeCategory>;
  createdAt: string;
  updatedAt?: string;
}

export type SkillColorTone = 'ice' | 'lavender' | 'blush' | 'slate';

export interface AISkill {
  id: string;
  name: string;
  description: string;
  prompt: string;
  colorTone: SkillColorTone;
  isCustom?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  skillId: string;
  subject: string;
  messageCount: number;
  lastMessagePreview: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imageDataUrl?: string;
  trapAlert?: string;
  formulaBlock?: string;
  shortcutLabel?: string;
  syllabusTag?: string;
  revisionNote?: string;
  mermaidCode?: string;
  skillName?: string;
  createdAt: string;
}

export type NoteCategory = 'Note' | 'Trap' | 'Formula' | 'Recall';

export interface SavedNote {
  id: string;
  title: string;
  category: NoteCategory;
  subject: string;
  topic: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export type LanguageMode = 'English' | 'Hinglish';
export type ResponseMode = 'AIR 10 Professor' | 'Sprint Fast';
export type DiagramMode = 'Visual Diagrams ON' | 'Skip Diagrams';

export interface UserProfile {
  displayName: string;
  email: string;
  sprintStartDate: string;
  sprintDay: number;
  streakCount: number;
  dailyGoalHours: number;
  targetRank: string;
  language: LanguageMode;
  weakSubjects: string[];
  responseMode: ResponseMode;
  diagramMode: DiagramMode;
  focusSubject: string;
  lastActiveDate: string;
}

export type AppTab = 'home' | 'ai' | 'tests' | 'vault';

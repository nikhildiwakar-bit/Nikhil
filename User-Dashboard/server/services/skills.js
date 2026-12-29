'use strict';
// The levels and strengths a coach can choose for a player. The app shows the same lists from public/js/skills.js.
const STAGES = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
const LEVELS = { school: 'School', city: 'City', state: 'State', national: 'National', international: 'International' };
const STRENGTHS = { backhand: 'Backhand throw', forehand: 'Forehand throw', long_throw: 'Long throws', catching: 'Catching', speed: 'Speed', stamina: 'Stamina', jumping: 'Jumping', cutting: 'Cutting (getting free)', defence: 'Defence', decisions: 'Decision making', leadership: 'Leadership', spirit: 'Teamwork and spirit' };

const COLUMNS = 'k.skill, k.level, k.strengths, k.improve, k.updated_at AS skills_at, ku.display_name AS skills_by';
const JOIN = 'LEFT JOIN student_skills k ON k.student_id = s.id LEFT JOIN users ku ON ku.id = k.updated_by';
const read = (s) => ({ ...s, strengths: s.strengths ? JSON.parse(s.strengths) : [] });

module.exports = { STAGES, LEVELS, STRENGTHS, COLUMNS, JOIN, read };

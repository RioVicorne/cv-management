import { describe, expect, it } from 'vitest';
import { formatSkillLabel } from './labels';

describe('formatSkillLabel', () => {
  it('viết hoa chữ đầu mỗi từ lowercase (ADR-180)', () => {
    expect(formatSkillLabel('react native')).toBe('React Native');
    expect(formatSkillLabel('docker')).toBe('Docker');
    expect(formatSkillLabel('c++')).toBe('C++');
  });

  it('giữ nguyên từ đã có chữ hoa hoặc chữ thường lẫn', () => {
    expect(formatSkillLabel('iOS')).toBe('iOS');
    expect(formatSkillLabel('AWS')).toBe('AWS');
    expect(formatSkillLabel('node.js')).toBe('Node.js');
    expect(formatSkillLabel('TypeScript')).toBe('TypeScript');
    // từ KHÔNG thuần lowercase → không tra bảng viết tắt
    expect(formatSkillLabel('Api')).toBe('Api');
  });

  it('từ viết tắt giữ CHỮ HOA thay vì chỉ hoa chữ đầu (ADR-349)', () => {
    expect(formatSkillLabel('api')).toBe('API');
    expect(formatSkillLabel('ios')).toBe('iOS');
    expect(formatSkillLabel('crm')).toBe('CRM');
    expect(formatSkillLabel('css')).toBe('CSS');
    expect(formatSkillLabel('rest')).toBe('REST');
    expect(formatSkillLabel('saas')).toBe('SaaS');
    expect(formatSkillLabel('oauth')).toBe('OAuth');
  });

  it('dấu chấm đầu: ".net" và ".Net" (dữ liệu JD thực) → ".NET"', () => {
    expect(formatSkillLabel('.net')).toBe('.NET');
    expect(formatSkillLabel('.Net')).toBe('.NET');
    expect(formatSkillLabel('.Net Core')).toBe('.NET Core');
  });

  it('áp cho TỪNG từ trong cụm nhiều từ', () => {
    expect(formatSkillLabel('rest api')).toBe('REST API');
    expect(formatSkillLabel('ui ux design')).toBe('UI UX Design');
    expect(formatSkillLabel('google sheets')).toBe('Google Sheets');
  });

  it('chuỗi rỗng, từ chỉ có dấu chấm và khoảng trắng thừa không lỗi', () => {
    expect(formatSkillLabel('')).toBe('');
    expect(formatSkillLabel('.')).toBe('.');
    expect(formatSkillLabel('  docker  ')).toBe('  Docker  ');
  });
});

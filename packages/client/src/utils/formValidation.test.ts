import { describe, expect, it } from 'vitest';
import {
  fieldError,
  usernameError,
  handleError,
  creditAmountError,
  fileNameError,
  taskOffsetError,
  cronFieldError,
  nonNegativeIntegerError,
  purchaseAmountError,
} from './formValidation';

describe('form constraints', () => {
  it('matches account rules and preserves password whitespace', () => {
    expect(fieldError('  ', { required: true })).toBeTruthy();
    expect(fieldError('bad@address', { type: 'email' })).toBeTruthy();
    expect(fieldError(' person@example.com ', { type: 'email' })).toBeUndefined();
    expect(fieldError('abc', { minLength: 8 })).toBeTruthy();
    expect(fieldError('123456789', { maxLength: 8 })).toBeTruthy();
    expect(fieldError('        ', { type: 'password', required: true, minLength: 8 })).toBeUndefined();
    expect(usernameError('hello-world_1.2')).toBeUndefined();
    expect(usernameError('hello world')).toBeTruthy();
    expect(fieldError('', { validate: handleError })).toBeUndefined();
    expect(handleError('@abc_123')).toBeUndefined();
    expect(handleError('@a!')).toBeTruthy();
  });
  it('rejects malformed money without rounding or changing the purchase', () => {
    for (const value of ['0', '-2', '1e3', '1.005', 'abc', '1.00junk'])
      expect(creditAmountError(value, 10000)).toBeTruthy();
    expect(creditAmountError('10.01', 1000)).toBeTruthy();
    expect(creditAmountError('10,00', 1000)).toBeUndefined();
    for (const value of ['4.99', '2000.01', '5.005']) expect(purchaseAmountError(value)).toBeTruthy();
    for (const value of ['5', '2000', '12.50']) expect(purchaseAmountError(value)).toBeUndefined();
  });
  it('allows names with dots, spaces and Unicode but rejects invalid path segments', () => {
    for (const value of ['.env', 'server.properties', 'my plugins', '世界.jar'])
      expect(fileNameError(value)).toBeUndefined();
    for (const value of ['.', '..', '../a', 'folder/name', 'a\\b', 'a\u0000b', '界'.repeat(86)])
      expect(fileNameError(value)).toBeTruthy();
    expect(fileNameError('/plugins/世界.jar', true)).toBeUndefined();
    for (const value of ['/../file', '/plugins/./file', '/plugins//file', '/'])
      expect(fileNameError(value, true)).toBeTruthy();
  });
  it('enforces integer amounts and store limits without parsing fractions or exponents', () => {
    for (const value of ['-1', '1.5', '1e3', 'NaN', '', '9007199254740992'])
      expect(nonNegativeIntegerError(value)).toBeTruthy();
    expect(nonNegativeIntegerError('10000001')).toBeTruthy();
    expect(nonNegativeIntegerError('1001', 1000)).toBeTruthy();
    expect(nonNegativeIntegerError('1000', 1000)).toBeUndefined();
    expect(nonNegativeIntegerError('0')).toBeUndefined();
    for (const value of ['0', '900']) expect(taskOffsetError(value)).toBeUndefined();
    for (const value of ['901', '-1', '1.5', '1e2']) expect(taskOffsetError(value)).toBeTruthy();
  });
  it('validates cron bounds, ranges, lists and nonzero steps', () => {
    for (const value of ['*', '*/5', '0-50/5', '0,15,30,45', '5/10'])
      expect(cronFieldError(value, 'minute')).toBeUndefined();
    for (const value of ['60', '5-2', '*/0', '*/61', '5,,6', 'every', '1.5'])
      expect(cronFieldError(value, 'minute')).toBeTruthy();
    expect(cronFieldError('24', 'hour')).toBeTruthy();
    expect(cronFieldError('0', 'month')).toBeTruthy();
    expect(cronFieldError('31', 'dayOfMonth')).toBeUndefined();
    expect(cronFieldError('7', 'dayOfWeek')).toBeTruthy();
  });
});

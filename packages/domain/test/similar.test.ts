import { describe, expect, it } from 'vitest';
import { similarFeatures, similarQuery, similarScore } from '../src/similar.ts';

describe('подбор по типу, PLAN §6.5.5', () => {
  it('бренд в начале и длинный заголовок не прячут тип', () => {
    const q = similarFeatures('Ozon merch стильная толстовка женская хлопок розовый');
    expect(similarScore(q, 'Худи женское', 'Хлопок')).toBeGreaterThan(0);
    expect(similarScore(q, 'Юбка женская', 'Хлопок розовый')).toBe(0);
  });
  it('явная аудитория исключает противоречие', () => {
    expect(similarScore(similarFeatures('платье женское'), 'Платье детское', 'Для девочек')).toBe(
      0,
    );
  });
  it('неизвестный тип требует несколько совпадений', () => {
    expect(
      similarScore(similarFeatures('Windows электронный ключ'), 'Пижама', 'Ключ к стилю'),
    ).toBe(0);
  });
  it('ввод не попадает в синтаксис tsquery', () => {
    expect(similarQuery(similarFeatures("'); DROP TABLE products; --"))).not.toContain(';');
  });
  it('назначение крема и рулонных штор нельзя ослабить ради выдачи', () => {
    const cream = similarFeatures('Крем для обуви из гладкой кожи');
    expect(similarScore(cream, 'Крем для лица', 'Для гладкой кожи')).toBe(0);
    expect(similarScore(cream, 'Крем для обуви', 'Уход за кожей')).toBeGreaterThan(0);
    const blinds = similarFeatures('Рулонные шторы на присосках');
    expect(similarScore(blinds, 'Шторы мрамор и блэкаут', '')).toBe(0);
  });
  it('аудитория из категории исключает товар с общим названием', () => {
    expect(similarScore(similarFeatures('Кроссовки мужские'), 'Кроссовки', '', 'Женщинам')).toBe(0);
    expect(
      similarScore(similarFeatures('Кроссовки мужские'), 'Кроссовки', '', 'Мужчинам'),
    ).toBeGreaterThan(0);
  });
});

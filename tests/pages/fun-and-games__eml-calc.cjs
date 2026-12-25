const compute = async (page, expression) => {
  await page.locator('input').fill(expression);
  await page.getByText('COMPILE').click();
  return page.evaluate(() => {
    const label = [...document.querySelectorAll('div')].find((d) => d.textContent.trim() === 'RESULT');
    return { result: label.nextElementSibling.textContent.trim(), eml: label.parentElement.lastElementChild.innerText.replace(/\s+/g, ' ') };
  });
};

module.exports = {
  page: '/fun-and-games/eml-calc.html',
  checks: [{
    name: 'answers for precedence, powers, negative roots, division by zero and very large and small numbers',
    async run({ page, expect }) {
      await page.getByText('RESULT').waitFor();
      const want = {
        '2 + 3 * 4': '14', '8 - 3 - 2': '3', '2 ^ 3 ^ 2': '512', '-2^2': '-4', '(-2)^2': '4', '2^-1': '0.5', '-3^2 + 1': '-8',
        '10^9': '1000000000', '10^10': '10000000000', '2^64': '18446744073709552000', '(-2)^31': '-2147483648', '0^0': '1',
        '1.5 / 10000000000': '1.5e-10', 'exp(-23)': '1.026187963e-10', '1/3': '0.3333333333',
        'sqrt(-4)': '2.000i', 'ln(-1)': '3.142i', 'sqrt(2)': '1.414213562', '1/0': '∞', '0/0': 'undefined',
      };
      const got = {};
      for (const expression of Object.keys(want)) got[expression] = (await compute(page, expression)).result;
      expect(got).toEqual(want);
    },
  }, {
    name: 'the EML tree gives the same value, zero and imaginary numbers included',
    async run({ page, expect }) {
      await page.getByText('RESULT').waitFor();
      for (const expression of ['2 + 3', '12345 * 6789', '10^9', '0 * 5', 'sqrt(0)', 'sqrt(-4)', '(-8)^(1/3)', '-5 * -3']) expect((await compute(page, expression)).eml, expression).toContain('✓ match');
    },
  }, {
    name: 'the whole tree can be scrolled into view on a phone',
    phone: true,
    async run({ page, expect }) {
      await page.getByText('RESULT').waitFor();
      await compute(page, '2 ^ 8 + 3 * 4');
      const hidden = await page.evaluate(() => { const svg = document.querySelector('svg'), box = svg.parentElement; box.scrollLeft = 0; return box.getBoundingClientRect().left - svg.getBoundingClientRect().left; });
      expect(hidden).toBeLessThanOrEqual(0);
    },
  }],
};

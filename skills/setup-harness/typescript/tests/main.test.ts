import { expect, test } from 'vitest'

import { main } from '../src/main'

test('the program starts', () => {
  expect(main).not.toThrow()
})

/**
 * Test file for type-based namespace detection
 * This tests the new AST-based scope detection feature
 */

// Custom type aliases to test (mimicking the user's types)
export type TranslateFn<Namespace extends string = never> = {
  (key: string): string
  rich: (key: string) => any
  markup: (key: string) => any
  raw: (key: string) => any
}

export type c<Namespace extends string = never> = (key: string) => string

// Test Case 1: Arrow function with TranslateFn type
export const getStatusLabel = (t: TranslateFn<'IndexPage'>) => {
  return t('title') // Should resolve to: IndexPage.title
}

// Test Case 2: Custom 'c' type alias
export const renderDescription = (t: c<'IndexPage'>) => {
  return t('description') // Should resolve to: IndexPage.description
}

// Test Case 3: Function declaration
export function formatTitle(t: TranslateFn<'Metadata'>) {
  return t('title') // Should resolve to: Metadata.title
}

// Test Case 4: Function expression
export const processTest = function(t: TranslateFn<'Test'>) {
  return t('title') // Should resolve to: Test.title
}

// Test Case 5: Arrow function with block body
export const getMultipleKeys = (t: TranslateFn<'IndexPage'>) => {
  const title = t('title')      // Should resolve to: IndexPage.title
  const desc = t('description') // Should resolve to: IndexPage.description
  return { title, desc }
}

// Test Case 6: Inline arrow function with expression body
export const shortFunction = (t: c<'Test'>) => t('title') // Should resolve to: Test.title

// Test Case 7: Multiple functions with different namespaces
export const fn1 = (t: TranslateFn<'IndexPage'>) => t('title')
export const fn2 = (t: TranslateFn<'Metadata'>) => t('title')
export const fn3 = (t: TranslateFn<'Test'>) => t('title')

// Test Case 8: Component with typed props
interface ComponentProps {
  t: TranslateFn<'IndexPage'>
}

export const TypedComponent = ({ t }: ComponentProps) => {
  return (
    <div>
      <h1>{t('title')}</h1>
      <p>{t('description')}</p>
    </div>
  )
}

// Test Case 9: Nested functions (inner function should have its own scope)
export const outerFunction = (tOuter: TranslateFn<'IndexPage'>) => {
  const innerFunction = (tInner: TranslateFn<'Test'>) => {
    return tInner('title') // Should resolve to: Test.title
  }
  return tOuter('title') // Should resolve to: IndexPage.title
}

// Test Case 10: Type name containing 'translate' (case-insensitive)
type MyCustomTranslateFn<T extends string> = (key: string) => string

export const customTranslate = (translate: MyCustomTranslateFn<'Metadata'>) => {
  // Note: This might not work perfectly since it's not a real TranslateFn,
  // but the type name contains 'translate' so it should be detected
  return 'custom'
}

// Test Case 11: JSX with methods (rich, markup, raw)
export const richTextComponent = (t: TranslateFn<'IndexPage'>) => {
  return (
    <div>
      {t('title')}
      {t.rich('title')}
      {t.markup('title')}
      {t.raw('title')}
    </div>
  )
}

export default TypedComponent

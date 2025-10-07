import { TextDocument } from 'vscode'
import { parse } from '@babel/parser'
// @ts-ignore
import traverse from '@babel/traverse'
import { Framework, ScopeRange } from './base'
import { LanguageId } from '~/utils'
import { RewriteKeySource, RewriteKeyContext, KeyStyle } from '~/core'

class NextIntlFramework extends Framework {
  id = 'next-intl'
  display = 'next-intl'
  namespaceDelimiter = '.'
  perferredKeystyle?: KeyStyle = 'nested'

  namespaceDelimiters = ['.']
  namespaceDelimitersRegex = /[\.]/g

  detection = {
    packageJSON: [
      'next-intl',
    ],
  }

  languageIds: LanguageId[] = [
    'javascript',
    'typescript',
    'javascriptreact',
    'typescriptreact',
    'ejs',
  ]

  usageMatchRegex = [
    // Basic usage
    '[^\\w\\d]t\\s*\\(\\s*[\'"`]({key})[\'"`]',

    // Rich text
    '[^\\w\\d]t\\s*\.rich\\s*\\(\\s*[\'"`]({key})[\'"`]',

    // Markup text
    '[^\\w\\d]t\\s*\.markup\\s*\\(\\s*[\'"`]({key})[\'"`]',

    // Raw text
    '[^\\w\\d]t\\s*\.raw\\s*\\(\\s*[\'"`]({key})[\'"`]',
  ]

  refactorTemplates(keypath: string) {
    // Ideally we'd automatically consider the namespace here. Since this
    // doesn't seem to be possible though, we'll generate all permutations for
    // the `keypath`. E.g. `one.two.three` will generate `three`, `two.three`,
    // `one.two.three`.

    const keypaths = keypath.split('.').map((cur, index, parts) => {
      return parts.slice(parts.length - index - 1).join('.')
    })
    return [
      ...keypaths.map(cur =>
        `{t('${cur}')}`,
      ),
      ...keypaths.map(cur =>
        `t('${cur}')`,
      ),
    ]
  }

  rewriteKeys(key: string, source: RewriteKeySource, context: RewriteKeyContext = {}) {
    const dottedKey = key.split(this.namespaceDelimitersRegex).join('.')

    // When the namespace is explicitly set, ignore the current namespace scope
    if (
      this.namespaceDelimiters.some(delimiter => key.includes(delimiter))
      && context.namespace
      && dottedKey.startsWith(context.namespace.split(this.namespaceDelimitersRegex).join('.'))
    ) {
      // +1 for the an extra `.`
      key = key.slice(context.namespace.length + 1)
    }

    return dottedKey
  }

  /**
   * Extract namespace from TypeScript type annotation
   * Handles patterns like: TranslateFn<'namespace'>, c<'namespace'>
   */
  private extractNamespaceFromTypeAnnotation(typeAnnotation: any): string | undefined {
    if (!typeAnnotation)
      return undefined

    // Handle TSTypeAnnotation wrapper
    if (typeAnnotation.type === 'TSTypeAnnotation')
      typeAnnotation = typeAnnotation.typeAnnotation

    // Handle TSTypeReference (e.g., TranslateFn<'namespace'>, c<'namespace'>)
    if (typeAnnotation.type === 'TSTypeReference') {
      const typeName = typeAnnotation.typeName

      // Check if it's a type we care about
      // Match: TranslateFn, c, or any type name containing 'Translate'
      const isRelevantType
        = (typeName.type === 'Identifier'
          && (typeName.name === 'TranslateFn'
            || typeName.name === 'c'
            || typeName.name.toLowerCase().includes('translate')))

      if (isRelevantType && typeAnnotation.typeParameters) {
        // Extract the first type parameter
        const firstParam = typeAnnotation.typeParameters.params?.[0]

        // Check if it's a string literal
        if (firstParam?.type === 'TSLiteralType' && firstParam.literal?.type === 'StringLiteral')
          return firstParam.literal.value
      }
    }

    return undefined
  }

  /**
   * Get scope ranges from runtime code (useTranslations, getTranslations calls)
   */
  private getScopeRangeFromRuntime(text: string): ScopeRange[] {
    const ranges: ScopeRange[] = []

    // Find matches of `useTranslations` and `getTranslations`. Later occurences will
    // override previous ones (this allows for multiple components with different
    // namespaces in the same file). Note that `getTranslations` can either be called
    // with a single string argument or an object with a `namespace` key.
    const regex = /(useTranslations\(\s*|getTranslations\(\s*|namespace:\s+)(['"`](.*?)['"`])?/g
    let prevGlobalScope = false
    for (const match of text.matchAll(regex)) {
      if (typeof match.index !== 'number')
        continue

      const namespace = match[3]

      // End previous scope
      if (prevGlobalScope)
        ranges[ranges.length - 1].end = match.index

      // Start a new scope if a namespace is provided
      if (namespace) {
        prevGlobalScope = true
        ranges.push({
          start: match.index,
          end: text.length,
          namespace,
        })
      }
    }

    return ranges
  }

  /**
   * Get scope ranges from TypeScript type annotations
   * Detects patterns like: (t: TranslateFn<'namespace'>) => { }
   */
  private getScopeRangeFromTypes(text: string): ScopeRange[] {
    const ranges: ScopeRange[] = []

    try {
      const ast = parse(text, {
        sourceType: 'unambiguous',
        plugins: [
          'jsx',
          'typescript',
          'decorators-legacy',
        ],
      })

      const handleFunctionParams = (path: any) => {
        if (!path.node.params)
          return

        for (const param of path.node.params) {
          // Handle simple identifier with type annotation: (t: TranslateFn<'ns'>)
          if (param.type === 'Identifier' && param.typeAnnotation) {
            const namespace = this.extractNamespaceFromTypeAnnotation(param.typeAnnotation)

            if (namespace && path.node.body) {
              // If body is a block statement, use its range
              if (path.node.body.type === 'BlockStatement' && path.node.body.start != null && path.node.body.end != null) {
                ranges.push({
                  start: path.node.body.start,
                  end: path.node.body.end,
                  namespace,
                })
              }
              // If body is an expression (arrow function), use the expression range
              else if (path.node.body.start != null && path.node.body.end != null) {
                ranges.push({
                  start: path.node.body.start,
                  end: path.node.body.end,
                  namespace,
                })
              }
            }
          }
          // Handle object pattern with type: ({ t }: { t: TranslateFn<'ns'> })
          else if (param.type === 'ObjectPattern' && param.typeAnnotation) {
            // For destructured parameters, try to extract from the type annotation
            const namespace = this.extractNamespaceFromTypeAnnotation(param.typeAnnotation)

            if (namespace && path.node.body) {
              if (path.node.body.type === 'BlockStatement' && path.node.body.start != null && path.node.body.end != null) {
                ranges.push({
                  start: path.node.body.start,
                  end: path.node.body.end,
                  namespace,
                })
              }
              else if (path.node.body.start != null && path.node.body.end != null) {
                ranges.push({
                  start: path.node.body.start,
                  end: path.node.body.end,
                  namespace,
                })
              }
            }
          }
        }
      }

      traverse(ast, {
        // Handle arrow functions: (t: TranslateFn<'ns'>) => { }
        ArrowFunctionExpression(path: any) {
          handleFunctionParams(path)
        },

        // Handle function declarations: function foo(t: TranslateFn<'ns'>) { }
        FunctionDeclaration(path: any) {
          handleFunctionParams(path)
        },

        // Handle function expressions: const foo = function(t: TranslateFn<'ns'>) { }
        FunctionExpression(path: any) {
          handleFunctionParams(path)
        },
      })
    }
    catch (error) {
      // If AST parsing fails, silently return empty array (fallback to regex-based detection)
      // This can happen for files with syntax errors or unsupported syntax
    }

    return ranges
  }

  getScopeRange(document: TextDocument): ScopeRange[] | undefined {
    if (!this.languageIds.includes(document.languageId as any))
      return

    const ranges: ScopeRange[] = []
    const text = document.getText()

    // 1. Detect runtime scopes (useTranslations, getTranslations)
    ranges.push(...this.getScopeRangeFromRuntime(text))

    // 2. Detect type-based scopes (TranslateFn<'namespace'>, c<'namespace'>)
    // Only for TypeScript files to avoid unnecessary parsing overhead
    if (document.languageId === 'typescript' || document.languageId === 'typescriptreact') {
      const typeRanges = this.getScopeRangeFromTypes(text)
      ranges.push(...typeRanges)
    }

    return ranges.length > 0 ? ranges : undefined
  }
}

export default NextIntlFramework

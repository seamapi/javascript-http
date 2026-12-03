import type { Blueprint, SeamAuthMethod } from '@seamapi/blueprint'
import { kebabCase } from 'change-case'
import type Metalsmith from 'metalsmith'

import {
  type EndpointsLayoutContext,
  setEndpointsLayoutContext,
} from './layouts/endpoints.js'
import {
  getResourceLayoutContexts,
  type ResourceIndexLayoutContext,
  type ResourceLayoutContext,
} from './layouts/resources.js'
import {
  type RouteIndexLayoutContext,
  type RouteLayoutContext,
  setRouteLayoutContext,
  toFilePath,
} from './layouts/route.js'

interface Metadata {
  blueprint: Blueprint
}

type File = RouteLayoutContext &
  RouteIndexLayoutContext &
  EndpointsLayoutContext &
  ResourceLayoutContext &
  ResourceIndexLayoutContext & { layout: string }

const rootPath = 'src/lib/routes'
const resourcesPath = 'src/lib/resources'

const supportedAuthMethods: SeamAuthMethod[] = [
  'api_key',
  'publishable_key',
  'client_session_token',
  'personal_access_token',
  'console_session_token',
]

export const http = (files: Metalsmith.Files, metalsmith: Metalsmith): void => {
  const metadata = metalsmith.metadata() as Metadata
  const { blueprint } = metadata

  const weeklyProgramAction = 'SET_THERMOSTAT_WEEKLY_PROGRAM'
  const actionTypes = blueprint.routes
    .find(({ path }) => path === '/action_attempts')
    ?.endpoints.find(({ path }) => path === '/action_attempts/list')
    ?.request.parameters.find(({ name }) => name === 'action_types')
  if (
    actionTypes?.format === 'list' &&
    actionTypes.itemFormat === 'enum' &&
    !blueprint.actionAttempts.some(
      ({ actionAttemptType }) => actionAttemptType === weeklyProgramAction,
    )
  ) {
    actionTypes.itemEnumValues = actionTypes.itemEnumValues.filter(
      ({ name }) => name !== weeklyProgramAction,
    )
  }

  const routes = blueprint.routes
    .filter((route) =>
      route.endpoints.some((endpoint) =>
        endpoint.authMethods.some((authMethod) =>
          supportedAuthMethods.includes(authMethod),
        ),
      ),
    )
    .filter((route) => !route.path.startsWith('/seam/mobile_sdk'))

  const namespaces = blueprint.namespaces.filter((namespace) =>
    routes.some((route) => route.parentPath === namespace.path),
  )

  const nodes = [...namespaces, ...routes]

  const routeIndexes: Record<string, Set<string>> = {}

  const k = `${rootPath}/seam-http.ts`
  files[k] = { contents: Buffer.from('\n') }
  const file = files[k] as unknown as File
  file.layout = 'route.hbs'
  setRouteLayoutContext(file, null, nodes)

  routeIndexes[''] ??= new Set()
  routeIndexes['']?.add('seam-http.js')

  const endpointsKey = `${rootPath}/seam-http-endpoints.ts`
  files[endpointsKey] = { contents: Buffer.from('\n') }
  const endpointFile = files[endpointsKey] as unknown as File
  endpointFile.layout = 'endpoints.hbs'
  setEndpointsLayoutContext(endpointFile, routes)
  routeIndexes['']?.add('seam-http-endpoints.js')

  const withoutWorkspaceKey = `${rootPath}/seam-http-without-workspace.ts`
  files[withoutWorkspaceKey] = { contents: Buffer.from('\n') }
  const withoutWorkspaceFile = files[withoutWorkspaceKey] as unknown as File
  withoutWorkspaceFile.layout = 'without-workspace.hbs'
  withoutWorkspaceFile.className = 'SeamHttpWithoutWorkspace'
  routeIndexes['']?.add('seam-http-without-workspace.js')

  const endpointsWithoutWorkspaceKey = `${rootPath}/seam-http-endpoints-without-workspace.ts`
  files[endpointsWithoutWorkspaceKey] = { contents: Buffer.from('\n') }
  const endpointWithoutWorkspaceFile = files[
    endpointsWithoutWorkspaceKey
  ] as unknown as File
  endpointWithoutWorkspaceFile.layout = 'endpoints.hbs'
  setEndpointsLayoutContext(endpointWithoutWorkspaceFile, routes, {
    withoutWorkspace: true,
  })
  routeIndexes['']?.add('seam-http-endpoints-without-workspace.js')

  const resourceContexts = getResourceLayoutContexts(blueprint)
  for (const resource of resourceContexts) {
    const resourceFile = {
      contents: Buffer.from('\n'),
      layout: 'resource.hbs',
      ...resource,
    }
    files[`${resourcesPath}/${resource.fileName}`] = resourceFile
  }
  const resourceIndexFile = {
    contents: Buffer.from('\n'),
    layout: 'resource-index.hbs',
    resources: resourceContexts,
  }
  files[`${resourcesPath}/index.ts`] = resourceIndexFile

  for (const node of nodes) {
    const path = toFilePath(node.path)
    const name = kebabCase(node.name)

    const k = `${rootPath}/${path}/${name}.ts`
    files[k] = { contents: Buffer.from('\n') }
    const file = files[k] as unknown as File
    file.layout = 'route.hbs'
    setRouteLayoutContext(file, node, nodes)

    routeIndexes[path] ??= new Set()
    routeIndexes[path]?.add(`${name}.js`)

    const pathParts = path.split('/')
    while (pathParts.length > 0) {
      const name = pathParts.pop()
      if (name == null) throw new Error('Unexpected null')
      const path = toFilePath(`/${pathParts.join('/')}`)
      routeIndexes[path] ??= new Set()
      routeIndexes[path]?.add(`${kebabCase(name)}/index.js`)
    }
  }

  for (const [path, routes] of Object.entries(routeIndexes)) {
    const k =
      path === '' ? `${rootPath}/index.ts` : `${rootPath}/${path}/index.ts`
    files[k] = { contents: Buffer.from('\n') }
    const file = files[k] as unknown as File
    file.layout = 'route-index.hbs'
    file.routes = [...routes]
  }
}

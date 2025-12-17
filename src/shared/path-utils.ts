import { homedir } from "os"
import { resolve, isAbsolute } from "path"
import { existsSync, readdirSync, statSync } from "fs"

export function expandTilde(pathStr: string): string {
  if (pathStr.startsWith("~/")) {
    return resolve(homedir(), pathStr.slice(2))
  }
  if (pathStr === "~") {
    return homedir()
  }
  return pathStr
}

export function expandPath(pathStr: string): string {
  const expanded = expandTilde(pathStr)
  return isAbsolute(expanded) ? expanded : resolve(process.cwd(), expanded)
}

function matchesGlobSegment(name: string, pattern: string): boolean {
  if (pattern === "*") return true
  if (pattern === "**") return true

  const regex = new RegExp(
    "^" +
      pattern
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/\?/g, ".") +
      "$"
  )
  return regex.test(name)
}

export async function resolveGlobPaths(pattern: string): Promise<string[]> {
  const expanded = expandPath(pattern)

  if (!pattern.includes("*")) {
    return existsSync(expanded) ? [expanded] : []
  }

  const parts = expanded.split("/")
  const firstWildcardIndex = parts.findIndex((p) => p.includes("*"))

  if (firstWildcardIndex === -1) {
    return existsSync(expanded) ? [expanded] : []
  }

  const baseDir = parts.slice(0, firstWildcardIndex).join("/") || "/"
  const remainingPattern = parts.slice(firstWildcardIndex)

  if (!existsSync(baseDir)) {
    return []
  }

  return resolveGlobRecursive(baseDir, remainingPattern)
}

function resolveGlobRecursive(currentDir: string, patterns: string[]): string[] {
  if (patterns.length === 0) {
    return [currentDir]
  }

  const [currentPattern, ...remainingPatterns] = patterns
  const results: string[] = []

  try {
    const entries = readdirSync(currentDir, { withFileTypes: true })

    // Handle ** (globstar) - matches zero or more directories
    if (currentPattern === "**") {
      // Try matching zero directories (skip ** and try next pattern)
      if (remainingPatterns.length > 0) {
        results.push(...resolveGlobRecursive(currentDir, remainingPatterns))
      }

      // Try matching one or more directories (descend and keep **)
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue
        if (entry.isDirectory()) {
          const fullPath = resolve(currentDir, entry.name)
          // Keep ** pattern to allow matching more levels
          results.push(...resolveGlobRecursive(fullPath, patterns))
        }
      }
    } else {
      // Normal pattern matching (*, ?, literal)
      // Only skip hidden files if pattern doesn't explicitly target them
      const patternTargetsDotfiles = currentPattern.startsWith(".")
      for (const entry of entries) {
        if (entry.name.startsWith(".") && !patternTargetsDotfiles) continue

        if (matchesGlobSegment(entry.name, currentPattern)) {
          const fullPath = resolve(currentDir, entry.name)

          if (remainingPatterns.length === 0) {
            results.push(fullPath)
          } else if (entry.isDirectory()) {
            results.push(...resolveGlobRecursive(fullPath, remainingPatterns))
          }
        }
      }
    }
  } catch {
    return []
  }

  return results
}

export async function resolveGlobPathsForDirs(pattern: string): Promise<string[]> {
  const paths = await resolveGlobPaths(pattern)
  return paths.filter((p) => {
    try {
      return statSync(p).isDirectory()
    } catch {
      return false
    }
  })
}

export async function resolveGlobPathsForFiles(pattern: string): Promise<string[]> {
  const paths = await resolveGlobPaths(pattern)
  return paths.filter((p) => {
    try {
      return statSync(p).isFile()
    } catch {
      return false
    }
  })
}

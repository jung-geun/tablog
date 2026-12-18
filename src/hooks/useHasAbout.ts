import { skipToken, useQuery } from "@tanstack/react-query"
import { queryKey } from "src/constants/queryKey"

export function useHasAbout(): boolean {
  return useQuery<boolean>({ queryKey: queryKey.hasAbout(), queryFn: skipToken }).data === true
}

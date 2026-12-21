import type {AppStateV1, ServiceInstance} from "@adr/contracts";
import {originOf} from "./permission-handler.js";

export function partitionFor(state: AppStateV1, svc: ServiceInstance): string {
  return state.profiles.find(profile => profile.id === svc.profileId)?.partitionName || `persist:wa-${svc.id}`;
}

export function serviceForOrigin(state: AppStateV1, partition: string, origin: string,
  home: (svc: ServiceInstance) => string): ServiceInstance | undefined {
  const services = state.services.filter(svc => !svc.deletedAt && partitionFor(state, svc) === partition);
  return services.find(svc => originOf(home(svc)) === originOf(origin))
    ?? services.find(svc => svc.kind === "browser" && !svc.customSite);
}

export function notificationChat(payload: string, serviceId: string): string | undefined {
  try {
    const chat: unknown = JSON.parse(payload);
    if (!chat || typeof chat !== "object" || !("serviceId" in chat) || chat.serviceId !== serviceId) return;
    if (!("title" in chat) || typeof chat.title !== "string" || chat.title.length > 512) return;
    return chat.title;
  } catch { return; }
}

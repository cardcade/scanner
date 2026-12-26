/** What cards can be kept in. Here, without database code, so that forms in the browser can use it. */
export const CONTAINERS = ["Box", "Binder", "Folder"] as const;
export type Container = (typeof CONTAINERS)[number];

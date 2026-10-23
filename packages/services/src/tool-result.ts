import type {
  CallToolResult,
  ContentBlock,
} from "@modelcontextprotocol/client";

/** Retains provider data fields, never transport/control metadata or arbitrary extras. */
export function projectToolResult(result: CallToolResult): CallToolResult {
  return {
    content: result.content.map(projectContent),
    ...(result.structuredContent === undefined
      ? {}
      : { structuredContent: result.structuredContent }),
    ...(result.isError === undefined ? {} : { isError: result.isError }),
  };
}
function projectContent(item: ContentBlock): ContentBlock {
  const annotations = item.annotations
    ? {
        annotations: {
          ...(item.annotations.audience === undefined
            ? {}
            : { audience: item.annotations.audience }),
          ...(item.annotations.priority === undefined
            ? {}
            : { priority: item.annotations.priority }),
          ...(item.annotations.lastModified === undefined
            ? {}
            : { lastModified: item.annotations.lastModified }),
        },
      }
    : {};
  switch (item.type) {
    case "text":
      return { type: "text", text: item.text, ...annotations };
    case "image":
      return {
        type: "image",
        data: item.data,
        mimeType: item.mimeType,
        ...annotations,
      };
    case "audio":
      return {
        type: "audio",
        data: item.data,
        mimeType: item.mimeType,
        ...annotations,
      };
    case "resource_link":
      return {
        type: "resource_link",
        uri: item.uri,
        name: item.name,
        ...(item.title === undefined ? {} : { title: item.title }),
        ...(item.description === undefined
          ? {}
          : { description: item.description }),
        ...(item.mimeType === undefined ? {} : { mimeType: item.mimeType }),
        ...(item.size === undefined ? {} : { size: item.size }),
        ...(item.icons === undefined
          ? {}
          : {
              icons: item.icons.map((icon) => {
                return {
                  src: icon.src,
                  ...(icon.mimeType === undefined
                    ? {}
                    : { mimeType: icon.mimeType }),
                  ...(icon.sizes === undefined ? {} : { sizes: icon.sizes }),
                  ...(icon.theme === undefined ? {} : { theme: icon.theme }),
                };
              }),
            }),
        ...annotations,
      };
    case "resource":
      return {
        type: "resource",
        resource: {
          uri: item.resource.uri,
          ...(item.resource.mimeType === undefined
            ? {}
            : { mimeType: item.resource.mimeType }),
          ...("text" in item.resource
            ? { text: item.resource.text }
            : { blob: item.resource.blob }),
        },
        ...annotations,
      };
    default:
      throw new Error("Unsupported tool content");
  }
}

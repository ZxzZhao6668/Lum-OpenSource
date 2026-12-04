const contactImages = import.meta.glob<string>("./wechatContact.png", {
  eager: true,
  query: "?url",
  import: "default",
});

export const wechatContactUrl = import.meta.env.VITE_LUM_WECHAT_QR || Object.values(contactImages)[0];

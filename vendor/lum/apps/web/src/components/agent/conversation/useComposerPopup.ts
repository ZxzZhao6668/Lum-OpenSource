import { computed, ref, watch, type Ref } from "vue";

/** 技能库和导演面板的定位父级不同，展开时都要给同一行创作工具留出空间。 */
export default function useComposerPopup(visible: Readonly<Ref<boolean>>, getAnchor: () => Element | null | undefined) {
  const height = ref(300);
  const offset = ref(0);
  const style = computed(() => ({ maxHeight: height.value + "px", marginBottom: offset.value + "px" }));
  watch(visible, (open, _previous, onCleanup) => {
    if (!open) return;
    const anchor = getAnchor();
    const composer = anchor?.closest(".agentComposer");
    const conversation = composer?.closest(".agentConversation");
    if (!anchor || !conversation || !composer) return;
    const fit = () => {
      const top = anchor.getBoundingClientRect().top;
      const room = top - conversation.getBoundingClientRect().top - 16;
      const gap = top - composer.getBoundingClientRect().top;
      offset.value = Math.max(0, Math.min(gap, room - 100));
      height.value = Math.max(38, Math.floor(room - offset.value));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(conversation);
    observer.observe(composer);
    observer.observe(anchor);
    onCleanup(() => observer.disconnect());
  }, { flush: "post" });
  return { height, style };
}

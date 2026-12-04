import { type SheetDetent, TrueSheet } from "@lodev09/react-native-true-sheet";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef } from "react";
import { theme } from "@/theme";

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  detents: SheetDetent[];
  scrollableRef?: RefObject<any>;
}

export function Sheet({
  visible,
  onClose,
  children,
  detents,
  scrollableRef,
}: SheetProps) {
  const ref = useRef<TrueSheet>(null);
  const presented = useRef(false);

  useEffect(() => {
    const sheet = ref.current;
    if (!sheet) return;
    if (visible) {
      presented.current = true;
      sheet.present().catch(() => {});
    } else if (presented.current) {
      presented.current = false;
      sheet.dismiss().catch(() => {});
    }
  }, [visible]);

  const handleDidDismiss = useCallback(() => {
    presented.current = false;
    onClose();
  }, [onClose]);

  return (
    <TrueSheet
      ref={ref}
      detents={detents}
      cornerRadius={16}
      grabber
      backgroundColor={theme.bgAlt}
      dimColor="#000000"
      style={{ flex: 1 }}
      scrollableRef={scrollableRef}
      onDidDismiss={handleDidDismiss}
    >
      {children}
    </TrueSheet>
  );
}
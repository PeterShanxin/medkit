export interface VisibleArea {
  top: number;
  height: number;
}

/** iOS and Android move a form above the keyboard with KeyboardAvoidingView. */
export const useVisibleArea = (): VisibleArea | null => null;

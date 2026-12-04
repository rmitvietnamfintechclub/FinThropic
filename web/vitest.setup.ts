import "@testing-library/jest-dom/vitest";
import { reveal } from "@/components/chat/ChatWindow/hooks/useBlockReveal.hook";

// An answer is shown whole at once in tests; the block reveal has its own test.
reveal.instant = true;

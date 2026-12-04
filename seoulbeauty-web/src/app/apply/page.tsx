import type { Metadata } from "next";
import HospitalApply from "@/components/HospitalApply";

export const metadata: Metadata = {
  title: "병원 입점 안내",
  description: "피부과·성형외과 미용시술 가격 비교 플랫폼 서울미녀에 병원을 등록하고 시술·지역으로 병원을 찾는 고객을 만나보세요. 2027년 6월까지 입점비 0원.",
};

export default function Page() { return <HospitalApply />; }

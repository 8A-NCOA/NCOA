/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from "../config/firebase.config";

export async function getAllSchedules(): Promise<any[]> {
    const snap = await db.collection("schedules").get();
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

/** 시작일이 from~to(YYYY-MM-DD, 양 끝 포함)인 일정 */
export async function getSchedulesStartingBetween(from: string, to: string): Promise<any[]> {
    const snap = await db.collection("schedules").where("startDate", ">=", from).where("startDate", "<=", to).get();
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

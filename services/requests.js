import AsyncStorage from '@react-native-async-storage/async-storage';
import { helpersNeeded, splitChores } from './pricing';
import { db } from '../pages/firebase';

/**
 * Posts a part-time job in the collection/shape the househelp screens listen to, and saves
 * the keys the map / arriving / job screens read. Returns the saved request (with its id).
 */
export const postPartimeRequest = async (user, chores, apartment, extras = {}) => {
  const { startDate = '', mode = '' } = extras;
  const quick = mode === 'quick';
  const apt = quick ? '' : apartment || user.apartmentsize || '';
  // Quick tasks are always one househelp, whatever the size of the client's home.
  const count = quick ? 1 : helpersNeeded(apt, chores.length);
  // Big homes get a team: one sub-job per househelp, each with its own share of the chores.
  // Every sub-job runs through the normal accept / arrive / work / pay flow on its own.
  const parts = count > 1 ? splitChores(chores, count) : [chores];
  const groupId = `grp_${Date.now()}`;
  const base = {
    clientData: user,
    clientId: user.id,
    clientName: user.name || [user.firstname, user.lastname].filter(Boolean).join(' '),
    clientEmail: user.email || '',
    phone: user.phone || user.phonenumber || '',
    address: user.address || '',
    apartmentType: apt,
    location: user.location || null,
    requestType: quick ? 'Quick task' : 'Part-time',
    startDate: startDate || 'Now',
    status: 'pending',
    isjobcompleted: false,
  };

  const saved = [];
  for (let i = 0; i < parts.length; i++) {
    const data = {
      ...base,
      jobid: `req_${Date.now()}_${i + 1}`,
      chores: parts[i],
      totalCost: parts[i].reduce((s, c) => s + (Number(c.price) || 0), 0),
      createdAt: Date.now() + i,
      ...(count > 1 ? { groupId, partIndex: i + 1, partCount: count } : {}),
    };
    const docRef = await db.collection('partimeRequest').add(data);
    await docRef.update({ id: docRef.id });
    saved.push({ ...data, id: docRef.id });
  }

  const first = saved[0];
  await AsyncStorage.multiSet([
    ['chores', JSON.stringify(first.chores)],
    ['total', `${first.totalCost}`],
    ['requestdata', JSON.stringify(first)],
    ['jobId', first.id],
  ]);
  return first;
};

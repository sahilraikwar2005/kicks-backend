import dns from 'dns';
import mongoose from 'mongoose';
import { env } from './env.js';
import User from '../modules/users/model.js';

try {
  dns.setServers(['8.8.8.8', '8.8.4.4']);
} catch (e) {
  // fallback if DNS set fails
}

export async function connectDatabase() {
  try {
    mongoose.set('strictQuery', true);
    await mongoose.connect(env.mongoUri, {
      autoIndex: false,
      serverSelectionTimeoutMS: 10000,
    });

    const userIndexes = await User.collection.indexes().catch((error) => {
      if (error?.codeName === 'NamespaceNotFound' || error?.code === 26) return [];
      throw error;
    });
    const legacyEmailIndex = userIndexes.find((index) => (
      index.key?.email === 1
      && index.unique
      && !index.partialFilterExpression
    ));
    if (legacyEmailIndex) await User.collection.dropIndex(legacyEmailIndex.name);
    await Promise.all(
      mongoose.modelNames().map((modelName) => mongoose.model(modelName).createIndexes()),
    );

    console.log('MongoDB connected successfully');
    return mongoose.connection;
  } catch (error) {
    console.error('MongoDB connection failed:', error.message);
    throw error;
  }
}

export function closeDatabase() {
  return mongoose.connection.close();
}
